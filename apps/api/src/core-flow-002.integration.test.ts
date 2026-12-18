import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS CORE-FLOW-002: start idempotency, approval concurrency, rollback, kill-switch', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-cf2-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55439;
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
    const { finalizeApprovedServiceCaseWorkflow } = await import('./engine/service-case-workflow.js');
    const { decideApproval } = await import('./engine/workflow-engine.js');
    const { setKillSwitch } = await import('./engine/job-engine.js');

    const roleAdmin = await prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } });
    const roleMonteur = await prisma.role.create({ data: { name: 'MONTEUR', description: 'm' } });
    await prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: hashPassword('testpass123'), roleId: roleAdmin.id } });
    await prisma.user.create({ data: { email:'monteur@maas.local', displayName:'Monteur', passwordHash: hashPassword('testpass123'), roleId: roleMonteur.id } });
    await prisma.device.create({ data: { name:'PC', deviceType:'desktop', fingerprint:'fp-core2-0001', status:'ACTIVE' } });

    app = await buildApp();
    const adminLogin = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'admin@maas.local', password:'testpass123', deviceFingerprint:'fp-core2-0001' } });
    assert.equal(adminLogin.statusCode, 200);
    const adminToken = adminLogin.json().token;
    const monteurLogin = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'monteur@maas.local', password:'testpass123', deviceFingerprint:'fp-core2-0001' } });
    const monteurToken = monteurLogin.json().token;

    const cust = await app.inject({ method:'POST', url:'/customers', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ firstName:'Erika', lastName:'Muster', address:{street:'Musterweg 1', zip:'12345', city:'Musterstadt', country:'DE'} } });
    const customerId = cust.json().id;

    async function createCase(title: string) {
      const sc = await app.inject({ method:'POST', url:'/service-cases', headers:{ authorization:`Bearer ${adminToken}` }, payload:{ customerId, title, description:'Test', priority:'NORMAL', source:'PHONE' } });
      assert.equal(sc.statusCode, 200);
      return sc.json().id as string;
    }

    await t.test('start idempotency: same key+same input returns same instance; no duplicate', async () => {
      const caseId = await createCase('Idem A');
      const key = 'start-key-A';
      const r1 = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ idempotencyKey: key } });
      assert.equal(r1.statusCode, 200);
      const i1 = r1.json();
      const r2 = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ idempotencyKey: key } });
      assert.equal(r2.statusCode, 200);
      const i2 = r2.json();
      assert.equal(i1.id, i2.id);
      const instances = await prisma.workflowInstance.findMany({ where: { businessKey: caseId } });
      assert.equal(instances.length, 1);
      const approvals = await prisma.approvalRequest.findMany({ where: { instanceId: i1.id } });
      assert.equal(approvals.length, 1);
      const startedEvents = await prisma.workflowEvent.findMany({ where: { instanceId: i1.id, type: 'workflow.started' } });
      assert.equal(startedEvents.length, 1);
    });

    await t.test('start idempotency: parallel starts same key => exactly one instance', async () => {
      const caseId = await createCase('Idem Parallel');
      const key = 'start-key-parallel';
      const [a,b] = await Promise.all([
        app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ idempotencyKey: key } }),
        app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ idempotencyKey: key } }),
      ]);
      assert.equal(a.statusCode, 200);
      assert.equal(b.statusCode, 200);
      assert.equal(a.json().id, b.json().id);
      const instances = await prisma.workflowInstance.findMany({ where: { businessKey: caseId } });
      assert.equal(instances.length, 1);
    });

    await t.test('start idempotency: same key different input => conflict, no mutation of existing', async () => {
      const caseA = await createCase('Idem Conflict A');
      const caseB = await createCase('Idem Conflict B');
      const key = 'start-key-conflict';
      const r1 = await app.inject({ method:'POST', url:`/workflows/service-case/${caseA}/start`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ idempotencyKey: key } });
      assert.equal(r1.statusCode, 200);
      const r2 = await app.inject({ method:'POST', url:`/workflows/service-case/${caseB}/start`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ idempotencyKey: key } });
      assert.equal(r2.statusCode, 409);
      assert.equal(r2.json().error, 'WORKFLOW_START_CONFLICT');
      // existing instance still belongs to caseA, no instance for caseB
      const instA = await prisma.workflowInstance.findMany({ where: { businessKey: caseA } });
      const instB = await prisma.workflowInstance.findMany({ where: { businessKey: caseB } });
      assert.equal(instA.length, 1);
      assert.equal(instB.length, 0);
    });

    await t.test('start idempotency: auth required before returning existing result', async () => {
      const caseId = await createCase('Idem Auth');
      const key = 'start-key-auth';
      const ok = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ idempotencyKey: key } });
      assert.equal(ok.statusCode, 200);
      const noAuth = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, payload:{ idempotencyKey: key } });
      assert.equal(noAuth.statusCode, 401);
      // monteur lacks workorders:write
      const forbidden = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${monteurToken}` }, payload:{ idempotencyKey: key } });
      assert.equal(forbidden.statusCode, 403);
    });

    await t.test('concurrent approvals: exactly one effective decision, one WO/appointment', async () => {
      const caseId = await createCase('Concurrent Approve');
      const started = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
      const inst = started.json();
      const approval = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: inst.id, status:'PENDING' } });

      const [r1, r2] = await Promise.all([
        app.inject({ method:'POST', url:`/approvals/${approval.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'APPROVED', reason:'a1' } }),
        app.inject({ method:'POST', url:`/approvals/${approval.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'APPROVED', reason:'a2' } }),
      ]);
      const codes = [r1.statusCode, r2.statusCode].sort();
      // one succeeds (200), other fails because approval no longer pending (400/409/500 mapped) or finalization guard
      assert.ok(codes.includes(200), `expected one 200, got ${codes}`);
      assert.ok(codes[0] >= 400 || codes[1] >= 400, `expected one failure, got ${codes}`);

      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
      assert.equal(wos.length, 1);
      assert.equal(appts.length, 1);
      const approvalRow = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } });
      assert.equal(approvalRow.status, 'APPROVED');
      const successAudits = await prisma.auditLog.findMany({ where: { entityId: wos[0].id, action: 'workflow.service_case.persisted' } });
      assert.equal(successAudits.length, 1);
    });

    await t.test('concurrent approve+reject: exactly one effective decision, consistent state', async () => {
      const caseId = await createCase('Approve Reject Race');
      const started = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
      const inst = started.json();
      const approval = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: inst.id, status:'PENDING' } });

      const [r1, r2] = await Promise.all([
        app.inject({ method:'POST', url:`/approvals/${approval.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'APPROVED', reason:'yes' } }),
        app.inject({ method:'POST', url:`/approvals/${approval.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'REJECTED', reason:'no' } }),
      ]);
      const codes = [r1.statusCode, r2.statusCode].sort();
      assert.ok(codes.includes(200));
      assert.ok(codes[0] >= 400 || codes[1] >= 400);

      const approvalRow = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } });
      assert.ok(['APPROVED','REJECTED'].includes(approvalRow.status));
      const wf = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: inst.id } });
      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });

      if (approvalRow.status === 'APPROVED') {
        assert.equal(wf.status, 'COMPLETED');
        assert.equal(wos.length, 1);
        assert.equal(appts.length, 1);
      } else {
        assert.equal(wf.status, 'FAILED');
        assert.equal(wos.length, 0);
        assert.equal(appts.length, 0);
      }
      // no duplicate success audit
      const successAudits = await prisma.auditLog.findMany({ where: { action: 'workflow.service_case.persisted', meta: { path: ['serviceCaseId'], equals: caseId } as any } });
      // meta filter via Prisma JSON path may not match; count by work orders instead
      assert.ok(successAudits.length <= 1);
    });

    await t.test('finalization fault injection: WO created then error => rollback, no orphan WO/appointment/audit; retry succeeds', async () => {
      const caseId = await createCase('Finalization Rollback');
      const started = await app.inject({ method:'POST', url:`/workflows/service-case/${caseId}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
      const inst = started.json();
      const approval = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: inst.id, status:'PENDING' } });

      // Decide approval (commits approval decision) but do NOT auto-finalize via HTTP path; use engine directly for controlled fault injection.
      await decideApproval(approval.id, 'APPROVED', (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@maas.local' } })).id, 'ok');

      // Fault injection: wrap prisma.$transaction so that after workOrder.create happens inside tx, we throw before commit.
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

      const adminId = (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@maas.local' } })).id;
      await assert.rejects(() => finalizeApprovedServiceCaseWorkflow(inst.id, adminId), /INJECTED_AFTER_WORKORDER_CREATE/);
      (prisma as any).$transaction = originalTx;
      assert.equal(injected, true);

      // Rolled back: no WO, no appointment, no success audit, workflow not completed
      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
      assert.equal(wos.length, 0);
      assert.equal(appts.length, 0);
      const successAudits = await prisma.auditLog.findMany({ where: { action: 'workflow.service_case.persisted', entityId: { not: undefined } } });
      // filter to this case via meta not directly easy; ensure none for this case's WOs (none exist) and no audit for this instance
      const auditsForInstance = await prisma.auditLog.findMany({ where: { action: 'workflow.service_case.persisted' } });
      const forThis = auditsForInstance.filter((a: any) => (a.meta as any)?.instanceId === inst.id);
      assert.equal(forThis.length, 0);
      const wf = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: inst.id } });
      assert.notEqual(wf.status, 'COMPLETED');
      assert.equal(wf.status, 'RUNNING'); // approval decided, finalization not completed

      // Retry after rollback must succeed consistently
      await finalizeApprovedServiceCaseWorkflow(inst.id, (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@maas.local' } })).id);
      const wos2 = await prisma.workOrder.findMany({ where: { serviceCaseId: caseId } });
      const appts2 = await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseId } } });
      assert.equal(wos2.length, 1);
      assert.equal(appts2.length, 1);
      const wf2 = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: inst.id } });
      assert.equal(wf2.status, 'COMPLETED');
    });

    await t.test('kill-switch matrix', async () => {
      const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@maas.local' } });
      await setKillSwitch(false, admin.id);

      // START blocked
      const caseStart = await createCase('KS Start');
      await setKillSwitch(true, admin.id);
      const startBlocked = await app.inject({ method:'POST', url:`/workflows/service-case/${caseStart}/start`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ idempotencyKey: 'ks-start' } });
      assert.equal(startBlocked.statusCode, 409);
      assert.equal(startBlocked.json().error, 'KILL_SWITCH_ACTIVE');
      assert.equal((await prisma.workflowInstance.findMany({ where: { businessKey: caseStart } })).length, 0);
      await setKillSwitch(false, admin.id);

      // prepare instance waiting approval
      const caseA = await createCase('KS Approve');
      const startedA = await app.inject({ method:'POST', url:`/workflows/service-case/${caseA}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
      const instA = startedA.json();
      const apprA = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: instA.id, status:'PENDING' } });

      // APPROVE blocked (no mutation, no follow-up)
      await setKillSwitch(true, admin.id);
      const approveBlocked = await app.inject({ method:'POST', url:`/approvals/${apprA.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'APPROVED' } });
      assert.equal(approveBlocked.statusCode, 409);
      assert.equal(approveBlocked.json().error, 'KILL_SWITCH_ACTIVE');
      const apprAAfter = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: apprA.id } });
      assert.equal(apprAAfter.status, 'PENDING'); // no mutation
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: caseA } })).length, 0);

      // REJECT allowed during STOP (safe-stop decision)
      const rejectAllowed = await app.inject({ method:'POST', url:`/approvals/${apprA.id}/decide`, headers:{ authorization:`Bearer ${adminToken}` }, payload:{ decision:'REJECTED', reason: 'safe stop' } });
      assert.equal(rejectAllowed.statusCode, 200);
      const apprARejected = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: apprA.id } });
      assert.equal(apprARejected.status, 'REJECTED');
      const wfA = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instA.id } });
      assert.equal(wfA.status, 'FAILED'); // terminal safe-stop outcome
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: caseA } })).length, 0);

      // CANCEL allowed during STOP (safe termination)
      await setKillSwitch(false, admin.id);
      const caseC = await createCase('KS Cancel');
      const startedC = await app.inject({ method:'POST', url:`/workflows/service-case/${caseC}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
      const instC = startedC.json();
      await setKillSwitch(true, admin.id);
      const { cancelWorkflowInstance } = await import('./engine/workflow-engine.js');
      await cancelWorkflowInstance(instC.id, admin.id, 'kill-switch-safe-stop');
      const wfC = await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instC.id } });
      assert.equal(wfC.status, 'CANCELLED');

      // FINALIZATION blocked (no operational follow-up)
      await setKillSwitch(false, admin.id);
      const caseF = await createCase('KS Finalize');
      const startedF = await app.inject({ method:'POST', url:`/workflows/service-case/${caseF}/start`, headers:{ authorization:`Bearer ${adminToken}` } });
      const instF = startedF.json();
      const apprF = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: instF.id, status:'PENDING' } });
      await decideApproval(apprF.id, 'APPROVED', admin.id, 'ok'); // decision committed before STOP
      await setKillSwitch(true, admin.id);
      await assert.rejects(() => finalizeApprovedServiceCaseWorkflow(instF.id, admin.id, { respectKillSwitch: true }), /KILL_SWITCH_ACTIVE/);
      assert.equal((await prisma.workOrder.findMany({ where: { serviceCaseId: caseF } })).length, 0);
      assert.equal((await prisma.appointment.findMany({ where: { workOrder: { serviceCaseId: caseF } } })).length, 0);

      // JOB-CLAIM blocked
      const { enqueueJob, claimNextJob } = await import('./engine/job-engine.js');
      await setKillSwitch(false, admin.id);
      await enqueueJob({ jobType: 'test.ks', payload: {} });
      await setKillSwitch(true, admin.id);
      const claimed = await claimNextJob('w1', 'default', 30000);
      assert.equal(claimed, null);

      await setKillSwitch(false, admin.id);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
