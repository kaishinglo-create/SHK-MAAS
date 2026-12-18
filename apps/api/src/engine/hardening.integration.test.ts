import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS-03 hardening: concurrent claims, crash recovery, RBAC endpoints', { timeout: 300000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-hard-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55436;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    const migrations = [
      '0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency','0004_work_order_report',
      '0005_work_order_report_review','0006_quote_drafts','0007_quote_versions','0008_invoice_drafts_payments',
      '0009_payment_allocation_correction_ref','0010_payment_record_reversal','0011_material_ledger'
    ];
    for (const m of migrations) {
      const mig = new URL(`../../../../packages/db/prisma/migrations/${m}/migration.sql`, import.meta.url).pathname;
      run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig}`);
    }

    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`;
    process.env.MAAS_JWT_SECRET = 'test-secret-test-secret-test-secret-123';
    process.env.MAAS_DEVICE_ENROLL_SECRET = 'enroll-secret-test';
    process.env.MAAS_ALLOW_PUBLIC_REGISTRATION = 'false';
    process.env.MAAS_CALL_RECORDING_DEFAULT = 'false';

    const { prisma } = await import('@maas/db');
    const jobs = await import('./job-engine.js');
    const { buildApp, hashPassword } = await import('../app.js');

    // --- concurrent claims (two parallel claims, one job) ---
    await jobs.enqueueJob({ jobType: 'concurrent', payload: { n: 1 } });
    const [cA, cB] = await Promise.all([
      jobs.claimNextJob('worker-A', 'default', 30000),
      jobs.claimNextJob('worker-B', 'default', 30000),
    ]);
    const claimedCount = [cA,cB].filter(Boolean).length;
    assert.equal(claimedCount, 1);
    const winner = cA || cB;
    await jobs.markJobRunning(winner.id, winner.workerId, winner.leaseToken);
    await jobs.completeJob(winner.id, winner.workerId, winner.leaseToken, { ok: true });

    // --- real process crash recovery ---
    const crashJob = await jobs.enqueueJob({ jobType: 'crash-test', payload: { x: 1 }, maxAttempts: 2 });
    const workerScript = join(dir, 'worker.mjs');
    writeFileSync(workerScript, `
import { prisma } from ${JSON.stringify(new URL('../../../../packages/db/src/index.ts', import.meta.url).pathname)};
import * as jobs from ${JSON.stringify(new URL('./job-engine.ts', import.meta.url).pathname)};
const job = await jobs.claimNextJob('crash-worker','default',1000);
if (!job) process.exit(2);
await jobs.markJobRunning(job.id,'crash-worker',job.leaseToken);
// simulate hard crash: exit without completing
process.exit(0);
`);
    const child = spawnSync(process.execPath, ['--import','tsx', workerScript], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
      encoding: 'utf8',
      timeout: 60000
    });
    assert.equal(child.status, 0, `worker script failed: ${child.stderr}\n${child.stdout}`);
    // make lease expired
    await prisma.jobExecution.update({ where: { id: crashJob.job.id }, data: { leasedUntil: new Date(Date.now()-5000) } });
    const reclaimed = await jobs.reclaimExpiredLeases();
    assert.ok(reclaimed >= 1);
    const afterCrash = await prisma.jobExecution.findUniqueOrThrow({ where: { id: crashJob.job.id } });
    assert.equal(afterCrash.status, 'QUEUED');
    // new worker can pick it up
    const picked = await jobs.claimNextJob('recovery-worker','default',30000);
    assert.ok(picked);
    assert.equal(picked.id, crashJob.job.id);
    await jobs.markJobRunning(picked.id,'recovery-worker',picked.leaseToken);
    await jobs.completeJob(picked.id,'recovery-worker',picked.leaseToken,{ recovered:true });
    const recovered = await prisma.jobExecution.findUniqueOrThrow({ where: { id: crashJob.job.id } });
    assert.equal(recovered.status, 'SUCCEEDED');

    // --- RBAC / security for new endpoints ---
    const roleAdmin = await prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } });
    const roleMonteur = await prisma.role.create({ data: { name: 'MONTEUR', description: 'm' } });
    await prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: hashPassword('testpass123'), roleId: roleAdmin.id } });
    await prisma.user.create({ data: { email:'monteur@maas.local', displayName:'Monteur', passwordHash: hashPassword('testpass123'), roleId: roleMonteur.id } });
    await prisma.device.create({ data: { name:'PC', deviceType:'desktop', fingerprint:'fp-12345678', status:'ACTIVE' } });
    app = await buildApp();
    const loginAdmin = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'admin@maas.local', password:'testpass123', deviceFingerprint:'fp-12345678' } });
    const adminToken = loginAdmin.json().token;
    const loginMonteur = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'monteur@maas.local', password:'testpass123', deviceFingerprint:'fp-12345678' } });
    const monteurToken = loginMonteur.json().token;

    // no auth rejected
    const noAuth = await app.inject({ method:'GET', url:'/automation/overview' });
    assert.equal(noAuth.statusCode, 401);
    // monteur has workorders:read so can view overview, but cannot mutate kill-switch/approvals
    const monteurOverview = await app.inject({ method:'GET', url:'/automation/overview', headers:{ authorization:`Bearer ${monteurToken}` } });
    assert.equal(monteurOverview.statusCode, 200);
    const monteurKill = await app.inject({ method:'POST', url:'/system/kill-switch', headers:{ authorization:`Bearer ${monteurToken}` }, payload:{ enabled:true } });
    assert.equal(monteurKill.statusCode, 403);
    const monteurDecide = await app.inject({ method:'POST', url:'/approvals/some-id/decide', headers:{ authorization:`Bearer ${monteurToken}` }, payload:{ decision:'APPROVED' } });
    assert.equal(monteurDecide.statusCode, 403);

    // admin can use automation endpoints
    const overview = await app.inject({ method:'GET', url:'/automation/overview', headers:{ authorization:`Bearer ${adminToken}` } });
    assert.equal(overview.statusCode, 200);
    assert.equal(typeof overview.json().killSwitch, 'boolean');
    const ks = await app.inject({ method:'POST', url:'/system/kill-switch', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ enabled:false } });
    assert.equal(ks.statusCode, 200);

    // end-to-end service case workflow via API
    const cust = await app.inject({ method:'POST', url:'/customers', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ firstName:'Max', lastName:'Mustermann' } });
    const customerId = cust.json().id;
    const sc = await app.inject({ method:'POST', url:'/service-cases', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ customerId, title:'Heizung kalt', description:'Kein Warmwasser', priority:'HIGH', source:'PHONE' } });
    const caseId = sc.json().id;
    const started = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
    assert.equal(started.statusCode, 200);
    assert.equal(started.json().status, 'WAITING_APPROVAL');
    const instId = started.json().id;
    const approval = (await prisma.approvalRequest.findFirst({ where: { instanceId: instId, status:'PENDING' } }));
    assert.ok(approval);
    const decided = await app.inject({ method:'POST', url:`/approvals/${approval!.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'APPROVED', reason:'ok' } });
    assert.equal(decided.statusCode, 200);
    const final = await app.inject({ method:'GET', url:`/workflows/instances/${instId}`, headers:{ authorization:`Bearer ${adminToken}` } });
    assert.equal(final.json().status, 'COMPLETED');
    const wos = (await app.inject({ method:'GET', url:'/work-orders', headers:{ authorization:`Bearer ${adminToken}` } })).json().items;
    assert.equal(wos.filter((w:any)=>w.serviceCaseId===caseId).length, 1);

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
