import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS WORKFLOW-RECOVERY-001: approved-not-finalized recovery', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-rec-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55443;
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
    const { runServiceCaseWorkflow, finalizeApprovedServiceCaseWorkflow, recoverApprovedServiceCaseWorkflow } = await import('./engine/service-case-workflow.js');
    const { decideApproval, cancelWorkflowInstance } = await import('./engine/workflow-engine.js');
    const { setKillSwitch } = await import('./engine/job-engine.js');

    const roleAdmin = await prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } });
    const roleMonteur = await prisma.role.create({ data: { name: 'MONTEUR', description: 'm' } });
    const admin = await prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: hashPassword('testpass123'), roleId: roleAdmin.id } });
    await prisma.user.create({ data: { email:'monteur@maas.local', displayName:'Monteur', passwordHash: hashPassword('testpass123'), roleId: roleMonteur.id } });
    await prisma.device.create({ data: { name:'PC', deviceType:'desktop', fingerprint:'fp-rec-0001', status:'ACTIVE' } });

    app = await buildApp();
    const adminLogin = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'admin@maas.local', password:'testpass123', deviceFingerprint:'fp-rec-0001' } });
    assert.equal(adminLogin.statusCode, 200);
    const adminToken = adminLogin.json().token;
    const monteurLogin = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'monteur@maas.local', password:'testpass123', deviceFingerprint:'fp-rec-0001' } });
    const monteurToken = monteurLogin.json().token;

    const cust = await app.inject({ method:'POST', url:'/customers', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ firstName:'Erika', lastName:'Muster', address:{street:'Musterweg 1', zip:'12345', city:'Musterstadt', country:'DE'} } });
    const customerId = cust.json().id;

    async function createCase(title: string) {
      const sc = await app.inject({ method:'POST', url:'/service-cases', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ customerId, title, description:'Test', priority:'NORMAL', source:'PHONE' } });
      assert.equal(sc.statusCode, 200);
      return sc.json().id as string;
    }

    // Synthetic state preparation: start workflow, decide APPROVED via engine, do NOT finalize.
    async function prepareApprovedNotFinalized(title: string) {
      const caseId = await createCase(title);
      const inst = await runServiceCaseWorkflow(caseId, admin.id, { idempotencyKey: `prep-${title}` });
      const approval = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: inst!.id, status:'PENDING' } });
      await decideApproval(approval.id, 'APPROVED', admin.id, 'synthetic-approved');
      const before = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: inst!.id }, include: { steps: true } });
      assert.equal(before.status, 'RUNNING');
      assert.equal(before.steps.find(s=>s.stepKey==='persist_work_order')?.status, 'PENDING');
      return { caseId, instanceId: inst!.id, approvalId: approval.id };
    }

    await t.test('approved + not finalized -> recovery succeeds (authorized endpoint)', async () => {
      const { caseId, instanceId } = await prepareApprovedNotFinalized('REC-OK');
      const res = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(res.statusCode, 200);
      const body = res.json();
      assert.equal(body.instance.status, 'COMPLETED');
      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
      assert.equal(wos.length, 1);
      assert.equal(appts.length, 1);
      const audits = await prisma.auditLog.findMany({ where: { action: 'workflow.service_case.persisted' } });
      assert.equal(audits.filter((a:any)=> (a.meta as any)?.instanceId===instanceId).length, 1);
    });

    await t.test('repeated recovery -> same result, no duplicates', async () => {
      const { caseId, instanceId } = await prepareApprovedNotFinalized('REC-REPEAT');
      const r1 = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(r1.statusCode, 200);
      const r2 = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(r2.statusCode, 200);
      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
      assert.equal(wos.length, 1);
      assert.equal(appts.length, 1);
      const successAudits = (await prisma.auditLog.findMany({ where: { action: 'workflow.service_case.persisted' } })).filter((a:any)=>(a.meta as any)?.instanceId===instanceId);
      assert.equal(successAudits.length, 1);
    });

    await t.test('two parallel recovery calls -> exactly one WO/appointment, no duplicates', async () => {
      const { caseId, instanceId } = await prepareApprovedNotFinalized('REC-PAR');
      const [a,b] = await Promise.all([
        app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } }),
        app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } }),
      ]);
      // either both 200 (one idempotent) or one 200 and one 409 conflict that is safe to retry; but no duplicates
      assert.ok([a.statusCode,b.statusCode].every(c => c===200 || c===409));
      assert.ok([a.statusCode,b.statusCode].includes(200));
      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
      assert.equal(wos.length, 1);
      assert.equal(appts.length, 1);
      const wf = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
      // if one was 409 conflict (rare P2034 window), recovery retry must succeed
      if (a.statusCode === 409 || b.statusCode === 409) {
        const r3 = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
        assert.equal(r3.statusCode, 200);
      }
      const wf2 = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
      assert.equal(wf2.status, 'COMPLETED');
    });

    await t.test('recovery parallel to normal finalization -> exactly one WO/appointment', async () => {
      const { caseId, instanceId } = await prepareApprovedNotFinalized('REC-RACE-NORMAL');
      const [a,b] = await Promise.allSettled([
        app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } }),
        finalizeApprovedServiceCaseWorkflow(instanceId, admin.id),
      ]);
      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
      assert.equal(wos.length, 1);
      assert.equal(appts.length, 1);
      const wf = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
      assert.equal(wf.status, 'COMPLETED');
      // at least one path succeeded; if API got conflict, retry is safe
      const aVal = a.status === 'fulfilled' ? a.value.statusCode : 500;
      if (aVal === 409) {
        const r3 = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
        assert.equal(r3.statusCode, 200);
      }
      void b;
    });

    await t.test('STOP active -> no mutation; after STOP lifted -> recovery succeeds', async () => {
      const { caseId, instanceId } = await prepareApprovedNotFinalized('REC-STOP');
      await setKillSwitch(true, admin.id);
      const blocked = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(blocked.statusCode, 409);
      assert.equal(blocked.json().error, 'KILL_SWITCH_ACTIVE');
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } })).length, 0);
      assert.equal((await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } })).status, 'RUNNING');

      await setKillSwitch(false, admin.id);
      const ok = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(ok.statusCode, 200);
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } })).length, 1);
      assert.equal((await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } })).status, 'COMPLETED');
    });

    await t.test('unauthenticated/unauthorized -> rejected', async () => {
      const { instanceId } = await prepareApprovedNotFinalized('REC-AUTH');
      const noAuth = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize` });
      assert.equal(noAuth.statusCode, 401);
      const forbidden = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${monteurToken}` } });
      assert.equal(forbidden.statusCode, 403);
      // no mutation
      assert.equal((await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } })).status, 'RUNNING');
    });

    await t.test('pending/reject/cancel states -> no follow-up actions', async () => {
      // pending (not approved)
      const casePending = await createCase('REC-PENDING');
      const instPending = await runServiceCaseWorkflow(casePending, admin.id);
      const rPending = await app.inject({ method:'POST', url:`/workflows/instances/${instPending!.id}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(rPending.statusCode, 409);
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: casePending } })).length, 0);

      // rejected
      const caseRejected = await createCase('REC-REJECTED');
      const instRejected = await runServiceCaseWorkflow(caseRejected, admin.id);
      const apprR = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: instRejected!.id, status:'PENDING' } });
      await app.inject({ method:'POST', url:`/approvals/${apprR.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'REJECTED', reason:'no' } });
      const rRejected = await app.inject({ method:'POST', url:`/workflows/instances/${instRejected!.id}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(rRejected.statusCode, 409);
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: caseRejected } })).length, 0);

      // cancelled
      const caseCancelled = await createCase('REC-CANCEL');
      const instCancelled = await runServiceCaseWorkflow(caseCancelled, admin.id);
      await cancelWorkflowInstance(instCancelled!.id, admin.id, 'cancel');
      const rCancelled = await app.inject({ method:'POST', url:`/workflows/instances/${instCancelled!.id}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(rCancelled.statusCode, 409);
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: caseCancelled } })).length, 0);
    });

    await t.test('error after first write -> complete rollback; retry after error -> exactly one successful finalization', async () => {
      const { caseId, instanceId } = await prepareApprovedNotFinalized('REC-ROLLBACK');
      const originalTx = prisma.$transaction.bind(prisma);
      let injected = false;
      (prisma as any).$transaction = async (arg: any, ...rest: any[]) => {
        if (typeof arg === 'function') {
          return originalTx(async (tx: any) => {
            const origCreate = tx.workOrder.create.bind(tx.workOrder);
            tx.workOrder.create = async (args: any) => {
              const res = await origCreate(args);
              injected = true;
              throw new Error('INJECTED_AFTER_WORKORDER_CREATE');
            };
            return arg(tx);
          }, ...rest);
        }
        return originalTx(arg, ...rest);
      };

      const failed = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      (prisma as any).$transaction = originalTx;
      assert.equal(injected, true);
      assert.equal(failed.statusCode >= 500, true); // injected error surfaces as 500
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } })).length, 0);
      assert.equal((await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } })).length, 0);
      const successAudits = (await prisma.auditLog.findMany({ where: { action: 'workflow.service_case.persisted' } })).filter((a:any)=>(a.meta as any)?.instanceId===instanceId);
      assert.equal(successAudits.length, 0);
      const wf = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
      assert.equal(wf.status, 'RUNNING'); // not falsely completed

      // retry after error
      const retry = await app.inject({ method:'POST', url:`/workflows/instances/${instanceId}/finalize`, headers:{ authorization:`Bearer ${adminToken}` } });
      assert.equal(retry.statusCode, 200);
      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
      assert.equal(wos.length, 1);
      assert.equal(appts.length, 1);
      const wf2 = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
      assert.equal(wf2.status, 'COMPLETED');
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
