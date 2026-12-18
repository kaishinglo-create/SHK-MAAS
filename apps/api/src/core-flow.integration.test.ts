import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS core flow: approval gating, rejection, RBAC, no-duplicates', { timeout: 300000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-core-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55438;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    const mig1 = new URL('../../../packages/db/prisma/migrations/0001_init/migration.sql', import.meta.url).pathname;
    const mig2 = new URL('../../../packages/db/prisma/migrations/0002_workflow_job_engine/migration.sql', import.meta.url).pathname;
    const mig3 = new URL('../../../packages/db/prisma/migrations/0003_workflow_start_idempotency/migration.sql', import.meta.url).pathname;
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig1}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig2}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig3}`);

    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`;
    process.env.MAAS_JWT_SECRET = 'test-jwt-secret-0123456789abcdef-VALID-LOCAL';
    process.env.MAAS_DEVICE_ENROLL_SECRET = 'test-device-enroll-secret-LOCAL-01';
    process.env.MAAS_ALLOW_PUBLIC_REGISTRATION = 'false';
    process.env.MAAS_CALL_RECORDING_DEFAULT = 'false';
    process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'false';

    const { buildApp, hashPassword } = await import('./app.js');
    const { prisma } = await import('@maas/db');

    const roleAdmin = await prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } });
    const roleMonteur = await prisma.role.create({ data: { name: 'MONTEUR', description: 'm' } });
    await prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: hashPassword('testpass123'), roleId: roleAdmin.id } });
    await prisma.user.create({ data: { email:'monteur@maas.local', displayName:'Monteur', passwordHash: hashPassword('testpass123'), roleId: roleMonteur.id } });
    await prisma.device.create({ data: { name:'PC', deviceType:'desktop', fingerprint:'fp-core-0001', status:'ACTIVE' } });

    app = await buildApp();
    const adminLogin = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'admin@maas.local', password:'testpass123', deviceFingerprint:'fp-core-0001' } });
    assert.equal(adminLogin.statusCode, 200);
    const adminToken = adminLogin.json().token;
    const monteurLogin = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'monteur@maas.local', password:'testpass123', deviceFingerprint:'fp-core-0001' } });
    const monteurToken = monteurLogin.json().token;

    // setup master data
    const cust = await app.inject({ method:'POST', url:'/customers', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ firstName:'Erika', lastName:'Muster', address:{street:'Musterweg 1', zip:'12345', city:'Musterstadt', country:'DE'} } });
    assert.equal(cust.statusCode, 200);
    const customerId = cust.json().id;
    const prop = await app.inject({ method:'POST', url:'/properties', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ customerId, name:'Haus', address:{street:'Musterweg 1', zip:'12345', city:'Musterstadt', country:'DE'} } });
    const propertyId = prop.json().id;
    const assetRes = await app.inject({ method:'POST', url:'/assets', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ propertyId, type:'Gasheizung' } });
    const assetId = assetRes.json().id;
    const sc = await app.inject({ method:'POST', url:'/service-cases', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ customerId, propertyId, assetId, title:'Heizung kalt', description:'Kein Warmwasser', priority:'HIGH', source:'PHONE' } });
    assert.equal(sc.statusCode, 200);
    const caseId = sc.json().id;

    // start workflow: should reach WAITING_APPROVAL with no WO/appointment yet
    const started = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
    assert.equal(started.statusCode, 200);
    const inst = started.json();
    assert.equal(inst.status, 'WAITING_APPROVAL');
    const steps = inst.steps;
    assert.equal(steps.find((s:any)=>s.stepKey==='validate_case')?.status, 'COMPLETED');
    assert.equal(steps.find((s:any)=>s.stepKey==='draft_work_order')?.status, 'COMPLETED');
    assert.equal(steps.find((s:any)=>s.stepKey==='propose_appointment')?.status, 'COMPLETED');
    assert.equal(steps.find((s:any)=>s.stepKey==='approval')?.status, 'WAITING_APPROVAL');
    assert.equal(steps.find((s:any)=>s.stepKey==='persist_work_order')?.status, 'PENDING');
    const wosBefore = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
    const apptsBefore = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
    assert.equal(wosBefore.length, 0);
    assert.equal(apptsBefore.length, 0);

    // invalid reference
    const badStart = await app.inject({ method:'POST', url:`/workflows/service-case/00000000-0000-0000-0000-000000000000/start`, headers:{ authorization:`Bearer ${adminToken}` } });
    assert.equal(badStart.statusCode >= 400, true);

    // unauthorized approval decision
    const approval = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: inst.id, status:'PENDING' } });
    const monteurDecide = await app.inject({ method:'POST', url:`/approvals/${approval.id}/decide`, headers:{ authorization:`Bearer ${monteurToken}` }, payload:{ decision:'APPROVED' } });
    assert.equal(monteurDecide.statusCode, 403);

    // approve -> creates WO+appointment, completes workflow, audit exists
    const decided = await app.inject({ method:'POST', url:`/approvals/${approval.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'APPROVED', reason:'ok' } });
    assert.equal(decided.statusCode, 200);
    const final = await app.inject({ method:'GET', url:`/workflows/instances/${inst.id}`, headers:{ authorization:`Bearer ${adminToken}` } });
    assert.equal(final.json().status, 'COMPLETED');
    const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId }, include: { appointments: true } });
    assert.equal(wos.length, 1);
    assert.equal(wos[0].serviceCaseId, caseId);
    assert.equal(wos[0].appointments.length, 1);
    const audit = await prisma.auditLog.findMany({ where: { entityId: wos[0].id, action: 'workflow.service_case.persisted' } });
    assert.equal(audit.length >= 1, true);

    // double approve should not create duplicate side effects
    const decidedAgain = await app.inject({ method:'POST', url:`/approvals/${approval.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'APPROVED', reason:'again' } });
    assert.equal(decidedAgain.statusCode >= 400, true);
    const wosAfter = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
    assert.equal(wosAfter.length, 1);

    // rejection path: no WO/appointment created
    const sc2 = await app.inject({ method:'POST', url:'/service-cases', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ customerId, title:'Störung 2', description:'Test', priority:'NORMAL', source:'PHONE' } });
    const case2 = sc2.json().id;
    const started2 = await app.inject({ method:'POST', url:`/workflows/service-case/${case2}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
    const inst2 = started2.json();
    const approval2 = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: inst2.id, status:'PENDING' } });
    const rejected = await app.inject({ method:'POST', url:`/approvals/${approval2.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'REJECTED', reason:'nein' } });
    assert.equal(rejected.statusCode, 200);
    const final2 = await app.inject({ method:'GET', url:`/workflows/instances/${inst2.id}`, headers:{ authorization:`Bearer ${adminToken}` } });
    assert.equal(final2.json().status, 'FAILED');
    const wos2 = await prisma.workOrder.findMany({ where: { serviceCaseId: case2 } });
    assert.equal(wos2.length, 0);

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
