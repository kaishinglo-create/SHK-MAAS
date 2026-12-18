import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS-03 engine integration (jobs+workflow)', { timeout: 240000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-eng-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55435;
  const bin = '/usr/lib/postgresql/17/bin';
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
    const { prisma } = await import('@maas/db');
    const jobs = await import('./job-engine.js');
    const wf = await import('./workflow-engine.js');
    const scwf = await import('./service-case-workflow.js');

    // --- Job idempotency ---
    const a = await jobs.enqueueJob({ jobType: 'demo', payload: { x: 1 }, idempotencyKey: 'k1' });
    const b = await jobs.enqueueJob({ jobType: 'demo', payload: { x: 1 }, idempotencyKey: 'k1' });
    assert.equal(a.deduped, false);
    assert.equal(b.deduped, true);
    assert.equal(a.job.id, b.job.id);

    // --- claim/complete ---
    const claimed = await jobs.claimNextJob('worker-1', 'default', 30000);
    assert.ok(claimed);
    const running = await jobs.markJobRunning(claimed.id, 'worker-1', claimed.leaseToken);
    assert.equal(running.status, 'RUNNING');
    const done = await jobs.completeJob(claimed.id, 'worker-1', claimed.leaseToken, { ok: true });
    assert.equal(done.status, 'SUCCEEDED');

    // --- concurrent claims ---
    await jobs.enqueueJob({ jobType: 'demo2', payload: { n: 1 } });
    const c1 = await jobs.claimNextJob('w1', 'default', 30000);
    const c2 = await jobs.claimNextJob('w2', 'default', 30000); // no other queued job
    assert.ok(c1);
    assert.equal(c2, null);

    // --- stale worker protection (fencing token) ---
    await jobs.markJobRunning(c1.id, 'w1', c1.leaseToken);
    await assert.rejects(() => jobs.completeJob(c1.id, 'w2', 'wrong-token', {}), /LEASE_FENCE_LOST/);
    await jobs.completeJob(c1.id, 'w1', c1.leaseToken, { ok: true });

    // --- retry + dead letter ---
    const r = await jobs.enqueueJob({ jobType: 'flaky', payload: {}, maxAttempts: 2 });
    const r1 = await jobs.claimNextJob('w1','default',30000); assert.ok(r1);
    await jobs.markJobRunning(r1.id,'w1',r1.leaseToken);
    await jobs.failJob(r1.id,'w1',r1.leaseToken,'boom1');
    const afterFail1 = await prisma.jobExecution.findUniqueOrThrow({ where: { id: r.job.id } });
    assert.equal(afterFail1.status, 'QUEUED');
    // make it due now
    await prisma.jobExecution.update({ where: { id: r.job.id }, data: { runAfter: new Date(Date.now()-1000) } });
    const r2 = await jobs.claimNextJob('w1','default',30000); assert.ok(r2);
    await jobs.markJobRunning(r2.id,'w1',r2.leaseToken);
    await jobs.failJob(r2.id,'w1',r2.leaseToken,'boom2');
    const afterFail2 = await prisma.jobExecution.findUniqueOrThrow({ where: { id: r.job.id } });
    assert.equal(afterFail2.status, 'DEAD_LETTER');
    const dl = await prisma.deadLetterJob.findMany({ where: { jobExecutionId: r.job.id } });
    assert.equal(dl.length, 1);

    // --- lease expiry reclaim ---
    const e = await jobs.enqueueJob({ jobType: 'expire', payload: {}, maxAttempts: 2 });
    const e1 = await jobs.claimNextJob('w1','default',1000); assert.ok(e1);
    await jobs.markJobRunning(e1.id,'w1',e1.leaseToken);
    await prisma.jobExecution.update({ where: { id: e1.id }, data: { leasedUntil: new Date(Date.now()-1000) } });
    const reclaimed = await jobs.reclaimExpiredLeases();
    assert.ok(reclaimed >= 1);
    const eAfter = await prisma.jobExecution.findUniqueOrThrow({ where: { id: e1.id } });
    assert.equal(eAfter.status, 'QUEUED');

    // --- setup user for audit-linked actions ---
    const role = await prisma.role.create({ data: { name: 'ADMIN2', description: 'a' } });
    const user = await prisma.user.create({ data: { email: 'admin2@maas.local', displayName: 'Admin2', passwordHash: 'x', roleId: role.id } });

    // --- kill switch blocks claim ---
    await jobs.setKillSwitch(true, user.id);
    await jobs.enqueueJob({ jobType: 'blocked', payload: {} });
    const blocked = await jobs.claimNextJob('w1','default',30000);
    assert.equal(blocked, null);
    await jobs.setKillSwitch(false, user.id);
    const unblocked = await jobs.claimNextJob('w1','default',30000);
    assert.ok(unblocked);
    await jobs.markJobRunning(unblocked.id,'w1',unblocked.leaseToken);
    await jobs.completeJob(unblocked.id,'w1',unblocked.leaseToken,{});

    // --- cancellation ---
    const cjob = await jobs.enqueueJob({ jobType: 'cancelme', payload: {} });
    const cancelled = await jobs.cancelJob(cjob.job.id, user.id);
    assert.equal(cancelled, true);
    const cjobAfter = await prisma.jobExecution.findUniqueOrThrow({ where: { id: cjob.job.id } });
    assert.equal(cjobAfter.status, 'CANCELLED');

    // --- workflow state machine + full business workflow ---
    const customer = await prisma.customer.create({ data: { firstName:'Erika', lastName:'Muster' } });
    const sc = await prisma.serviceCase.create({ data: { customerId: customer.id, title:'Heizung', description:'Test', priority:'NORMAL', source:'MANUAL', status:'OPEN' } });

    const inst = await scwf.runServiceCaseWorkflow(sc.id, user.id);
    assert.ok(inst);
    assert.equal(inst!.status, 'WAITING_APPROVAL');
    const steps = inst!.steps;
    assert.equal(steps.find(s=>s.stepKey==='validate_case')?.status, 'COMPLETED');
    assert.equal(steps.find(s=>s.stepKey==='draft_work_order')?.status, 'COMPLETED');
    assert.equal(steps.find(s=>s.stepKey==='propose_appointment')?.status, 'COMPLETED');
    assert.equal(steps.find(s=>s.stepKey==='approval')?.status, 'WAITING_APPROVAL');

    // illegal transition: cannot complete instance directly
    await assert.rejects(() => wf.completeStep(inst!.id, 'approval', {}, user.id), /STEP_NOT_RUNNING|INSTANCE_NOT_RUNNABLE/);

    const pendingApproval = await prisma.approvalRequest.findFirstOrThrow({ where: { instanceId: inst!.id, status: 'PENDING' } });
    await wf.decideApproval(pendingApproval.id, 'APPROVED', user.id, 'ok');
    const finalized = await scwf.finalizeApprovedServiceCaseWorkflow(inst!.id, user.id);
    assert.equal(finalized!.status, 'COMPLETED');
    const finalSteps = finalized!.steps;
    assert.equal(finalSteps.find(s=>s.stepKey==='persist_work_order')?.status, 'COMPLETED');
    assert.equal(finalSteps.find(s=>s.stepKey==='write_audit')?.status, 'COMPLETED');

    const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: sc.id } });
    assert.equal(wos.length, 1);
    const apts = await prisma.appointment.findMany({ where: { workOrderId: wos[0].id } });
    assert.equal(apts.length, 1);

    const audit = await prisma.auditLog.findMany({ where: { entityId: wos[0].id, action: 'workflow.service_case.persisted' } });
    assert.equal(audit.length >= 1, true);

    await prisma.$disconnect();
  } finally {
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
