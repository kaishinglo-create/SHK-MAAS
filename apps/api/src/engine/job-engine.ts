import { prisma } from '@maas/db';
import { randomUUID } from 'node:crypto';

export type EnqueueJobInput = {
  jobType: string;
  payload?: unknown;
  queue?: string;
  maxAttempts?: number;
  timeoutMs?: number;
  idempotencyKey?: string;
  runAfter?: Date;
  priority?: number;
  workflowInstanceId?: string;
  stepKey?: string;
};

export async function getKillSwitch(): Promise<boolean> {
  const row = await prisma.systemSetting.findUnique({ where: { key: 'jobs.kill_switch' } });
  return Boolean((row?.value as any)?.enabled);
}

export async function setKillSwitch(enabled: boolean, actorId?: string) {
  await prisma.systemSetting.upsert({
    where: { key: 'jobs.kill_switch' },
    update: { value: { enabled, updatedBy: actorId ?? null, at: new Date().toISOString() } as any },
    create: { key: 'jobs.kill_switch', value: { enabled, updatedBy: actorId ?? null, at: new Date().toISOString() } as any }
  });
  await prisma.auditLog.create({ data: { actorId, action: enabled ? 'jobs.kill_switch.enabled' : 'jobs.kill_switch.disabled', entity: 'system_setting', entityId: 'jobs.kill_switch', meta: { enabled } as any } });
}

export async function enqueueJob(input: EnqueueJobInput) {
  if (input.idempotencyKey) {
    const existing = await prisma.jobExecution.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return { job: existing, deduped: true };
  }
  try {
    const job = await prisma.jobExecution.create({
      data: {
        jobType: input.jobType,
        payload: (input.payload ?? {}) as any,
        queue: input.queue ?? 'default',
        maxAttempts: input.maxAttempts ?? 3,
        timeoutMs: input.timeoutMs ?? 30000,
        idempotencyKey: input.idempotencyKey,
        runAfter: input.runAfter ?? new Date(),
        priority: input.priority ?? 0,
        workflowInstanceId: input.workflowInstanceId,
        stepKey: input.stepKey,
        status: 'QUEUED'
      }
    });
    return { job, deduped: false };
  } catch (e: any) {
    // unique idempotency race
    if (input.idempotencyKey && String(e?.code) === 'P2002') {
      const existing = await prisma.jobExecution.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (existing) return { job: existing, deduped: true };
    }
    throw e;
  }
}

export async function claimNextJob(workerId: string, queue = 'default', leaseMs = 30000, maxConcurrency = 5) {
  if (await getKillSwitch()) return null;
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + leaseMs);
  const leaseToken = randomUUID();
  // concurrency limit (simple per-queue)
  const running = await prisma.jobExecution.count({ where: { queue, status: { in: ['LEASED','RUNNING'] } } });
  if (running >= maxConcurrency) return null;
  // Atomic claim: only QUEUED jobs whose runAfter passed
  const rows = await prisma.$queryRaw<any[]>`
    UPDATE "JobExecution"
    SET status = 'LEASED', "workerId" = ${workerId}, "leaseToken" = ${leaseToken}, "leasedUntil" = ${leaseUntil}, "heartbeatAt" = ${now}, "updatedAt" = ${now}
    WHERE id = (
      SELECT id FROM "JobExecution"
      WHERE queue = ${queue}
        AND status = 'QUEUED'
        AND "runAfter" <= ${now}
      ORDER BY priority DESC, "createdAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *;
  `;
  return rows[0] ?? null;
}

export async function sweepTimedOutJobs() {
  const now = new Date();
  // jobs running past timeout based on startedAt+timeoutMs
  const rows = await prisma.$queryRaw<any[]>`
    SELECT id, "workerId", "leaseToken" FROM "JobExecution"
    WHERE status = 'RUNNING' AND "startedAt" IS NOT NULL AND ("startedAt" + ("timeoutMs" * interval '1 millisecond')) < ${now}
    LIMIT 50
  `;
  for (const r of rows) {
    try { await failJob(r.id, r.workerId, r.leaseToken, 'TIMEOUT'); } catch { /* stale/handled */ }
  }
  return rows.length;
}

export async function heartbeatJob(jobId: string, workerId: string, leaseToken: string, leaseMs = 30000) {
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + leaseMs);
  const res = await prisma.jobExecution.updateMany({
    where: { id: jobId, workerId, leaseToken, status: { in: ['LEASED','RUNNING'] } },
    data: { heartbeatAt: now, leasedUntil: leaseUntil, updatedAt: now }
  });
  return res.count === 1;
}

export async function markJobRunning(jobId: string, workerId: string, leaseToken: string) {
  const res = await prisma.jobExecution.updateMany({
    where: { id: jobId, workerId, leaseToken, status: 'LEASED' },
    data: { status: 'RUNNING', startedAt: new Date(), attempt: { increment: 1 } as any, updatedAt: new Date() }
  });
  if (res.count !== 1) throw new Error('LEASE_FENCE_LOST');
  return prisma.jobExecution.findUniqueOrThrow({ where: { id: jobId } });
}

export async function completeJob(jobId: string, workerId: string, leaseToken: string, result?: unknown) {
  const now = new Date();
  const res = await prisma.jobExecution.updateMany({
    where: { id: jobId, workerId, leaseToken, status: { in: ['LEASED','RUNNING'] } },
    data: { status: 'SUCCEEDED', result: (result ?? {}) as any, completedAt: now, updatedAt: now, leaseToken: null, leasedUntil: null }
  });
  if (res.count !== 1) throw new Error('LEASE_FENCE_LOST');
  await prisma.auditLog.create({ data: { action: 'job.succeeded', entity: 'job_execution', entityId: jobId, meta: { workerId } as any } });
  return prisma.jobExecution.findUniqueOrThrow({ where: { id: jobId } });
}

function backoffMs(attempt: number) {
  const base = 500;
  return Math.min(base * Math.pow(2, Math.max(0, attempt - 1)), 30000);
}

export async function failJob(jobId: string, workerId: string, leaseToken: string, error: string) {
  const now = new Date();
  const job = await prisma.jobExecution.findUnique({ where: { id: jobId } });
  if (!job) throw new Error('JOB_NOT_FOUND');
  // fencing: only current lease owner can transition
  if (job.workerId !== workerId || job.leaseToken !== leaseToken || !['LEASED','RUNNING'].includes(job.status)) {
    throw new Error('LEASE_FENCE_LOST');
  }
  const nextAttempt = job.attempt; // attempt already incremented on markRunning
  if (nextAttempt >= job.maxAttempts) {
    await prisma.$transaction([
      prisma.jobExecution.update({ where: { id: jobId }, data: { status: 'DEAD_LETTER', error, failedAt: now, updatedAt: now, leaseToken: null, leasedUntil: null } }),
      prisma.deadLetterJob.create({ data: { jobExecutionId: jobId, queue: job.queue, jobType: job.jobType, payload: job.payload as any, error, attempts: nextAttempt } }),
      prisma.auditLog.create({ data: { action: 'job.dead_lettered', entity: 'job_execution', entityId: jobId, meta: { error, attempts: nextAttempt } as any } })
    ]);
    return prisma.jobExecution.findUniqueOrThrow({ where: { id: jobId } });
  }
  const runAfter = new Date(now.getTime() + backoffMs(nextAttempt));
  await prisma.jobExecution.update({ where: { id: jobId }, data: { status: 'QUEUED', error, failedAt: now, runAfter, updatedAt: now, workerId: null, leaseToken: null, leasedUntil: null } });
  await prisma.auditLog.create({ data: { action: 'job.retry_scheduled', entity: 'job_execution', entityId: jobId, meta: { error, attempt: nextAttempt, runAfter } as any } });
  return prisma.jobExecution.findUniqueOrThrow({ where: { id: jobId } });
}

export async function reclaimExpiredLeases() {
  const now = new Date();
  // expired leased/running jobs -> requeue or dead-letter depending on attempts
  const expired = await prisma.jobExecution.findMany({ where: { status: { in: ['LEASED','RUNNING'] }, leasedUntil: { lt: now } }, take: 50 });
  let reclaimed = 0;
  for (const job of expired) {
    reclaimed++;
    if (job.attempt >= job.maxAttempts) {
      await prisma.$transaction([
        prisma.jobExecution.update({ where: { id: job.id }, data: { status: 'DEAD_LETTER', error: 'LEASE_EXPIRED', failedAt: now, updatedAt: now, workerId: null, leaseToken: null, leasedUntil: null } }),
        prisma.deadLetterJob.create({ data: { jobExecutionId: job.id, queue: job.queue, jobType: job.jobType, payload: job.payload as any, error: 'LEASE_EXPIRED', attempts: job.attempt } })
      ]);
    } else {
      await prisma.jobExecution.update({ where: { id: job.id }, data: { status: 'QUEUED', error: 'LEASE_EXPIRED', runAfter: now, updatedAt: now, workerId: null, leaseToken: null, leasedUntil: null } });
    }
  }
  return reclaimed;
}

export async function cancelJob(jobId: string, actorId?: string) {
  const now = new Date();
  const res = await prisma.jobExecution.updateMany({ where: { id: jobId, status: { in: ['QUEUED','LEASED'] } }, data: { status: 'CANCELLED', updatedAt: now, error: 'CANCELLED' } });
  if (res.count === 1) await prisma.auditLog.create({ data: { actorId, action: 'job.cancelled', entity: 'job_execution', entityId: jobId, meta: {} as any } });
  return res.count === 1;
}

export async function markTimedOut(jobId: string, workerId: string, leaseToken: string) {
  // treat as failure path
  return failJob(jobId, workerId, leaseToken, 'TIMEOUT');
}
