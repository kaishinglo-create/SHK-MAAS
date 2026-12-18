import { prisma } from '@maas/db';
import { z } from 'zod';
import { createHash } from 'node:crypto';

export const stepSpecSchema = z.object({
  stepKey: z.string().min(1),
  name: z.string().min(1),
  dependsOn: z.array(z.string()).default([]),
  kind: z.enum(['AUTO','APPROVAL']).default('AUTO')
});
export const workflowSpecSchema = z.object({
  steps: z.array(stepSpecSchema).min(1)
});
export type WorkflowSpec = z.infer<typeof workflowSpecSchema>;

const allowedInstanceTransitions: Record<string, string[]> = {
  DRAFT: ['READY','CANCELLED'],
  READY: ['RUNNING','CANCELLED','FAILED'],
  RUNNING: ['WAITING_APPROVAL','COMPLETED','FAILED','CANCELLED'],
  WAITING_APPROVAL: ['RUNNING','CANCELLED','FAILED'],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: []
};

function assertTransition(from: string, to: string) {
  const allowed = allowedInstanceTransitions[from] || [];
  if (!allowed.includes(to)) throw new Error(`ILLEGAL_TRANSITION:${from}->${to}`);
}

function checksumSpec(spec: unknown) {
  return createHash('sha256').update(JSON.stringify(spec)).digest('hex');
}

export async function createWorkflowDefinition(input: { key: string; name: string; description?: string; spec: unknown }) {
  const spec = workflowSpecSchema.parse(input.spec);
  const def = await prisma.workflowDefinition.create({ data: { key: input.key, name: input.name, description: input.description } });
  const version = await prisma.workflowVersion.create({ data: { definitionId: def.id, version: 1, spec: spec as any, checksum: checksumSpec(spec) } });
  return { definition: def, version };
}

export async function publishWorkflowVersion(definitionId: string, spec: unknown) {
  const parsed = workflowSpecSchema.parse(spec);
  const latest = await prisma.workflowVersion.findFirst({ where: { definitionId }, orderBy: { version: 'desc' } });
  if (latest) {
    const used = await prisma.workflowInstance.count({ where: { versionId: latest.id } });
    // existing versions are immutable; publish creates a new version
    if (used >= 0) {
      // no-op, just ensures we never mutate
    }
  }
  const next = (latest?.version ?? 0) + 1;
  return prisma.workflowVersion.create({ data: { definitionId, version: next, spec: parsed as any, checksum: checksumSpec(parsed) } });
}

export async function startWorkflowInstance(input: { definitionKey: string; businessKey?: string; input?: unknown; actorId?: string }) {
  const def = await prisma.workflowDefinition.findUniqueOrThrow({ where: { key: input.definitionKey } });
  const version = await prisma.workflowVersion.findFirstOrThrow({ where: { definitionId: def.id }, orderBy: { version: 'desc' } });
  const spec = workflowSpecSchema.parse(version.spec);
  return prisma.$transaction(async (tx) => {
    const instance = await tx.workflowInstance.create({
      data: { definitionId: def.id, versionId: version.id, status: 'RUNNING', businessKey: input.businessKey, input: (input.input ?? {}) as any, context: {} as any, startedAt: new Date() }
    });
    for (const s of spec.steps) {
      await tx.workflowStep.create({ data: { instanceId: instance.id, stepKey: s.stepKey, name: s.name, status: 'PENDING', dependsOn: s.dependsOn as any } });
    }
    await tx.workflowEvent.create({ data: { instanceId: instance.id, type: 'workflow.started', payload: { definitionKey: input.definitionKey, version: version.version } as any, actorId: input.actorId } });
    await tx.auditLog.create({ data: { actorId: input.actorId, action: 'workflow.started', entity: 'workflow_instance', entityId: instance.id, meta: { definitionKey: input.definitionKey, version: version.version } as any } });
    return instance;
  });
}

export async function getWorkflowInstance(id: string) {
  return prisma.workflowInstance.findUnique({ where: { id }, include: { steps: { orderBy: { createdAt: 'asc' } }, events: { orderBy: { createdAt: 'asc' } }, approvals: true, version: true, definition: true } });
}

async function canRunStep(instanceId: string, stepKey: string) {
  const step = await prisma.workflowStep.findUniqueOrThrow({ where: { instanceId_stepKey: { instanceId, stepKey } } });
  const deps = (step.dependsOn as any as string[]) || [];
  if (deps.length === 0) return { ok: true, step };
  const depSteps = await prisma.workflowStep.findMany({ where: { instanceId, stepKey: { in: deps } } });
  const ok = depSteps.length === deps.length && depSteps.every(d => d.status === 'COMPLETED');
  return { ok, step, deps, depSteps };
}

export async function markStepRunning(instanceId: string, stepKey: string, actorId?: string) {
  return prisma.$transaction(async (tx) => {
    const inst = await tx.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
    if (inst.status !== 'RUNNING') throw new Error(`INSTANCE_NOT_RUNNABLE:${inst.status}`);
    const step = await tx.workflowStep.findUniqueOrThrow({ where: { instanceId_stepKey: { instanceId, stepKey } } });
    if (!['PENDING','FAILED'].includes(step.status)) throw new Error(`STEP_NOT_RUNNABLE:${step.status}`);
    const deps = (step.dependsOn as any as string[]) || [];
    if (deps.length) {
      const depSteps = await tx.workflowStep.findMany({ where: { instanceId, stepKey: { in: deps } } });
      if (!(depSteps.length === deps.length && depSteps.every(d => d.status === 'COMPLETED'))) throw new Error('STEP_DEPENDENCIES_NOT_MET');
    }
    const updated = await tx.workflowStep.update({ where: { id: step.id }, data: { status: 'RUNNING', startedAt: step.startedAt ?? new Date(), attempt: { increment: 1 } } });
    await tx.workflowInstance.update({ where: { id: instanceId }, data: { currentStep: stepKey } });
    await tx.workflowEvent.create({ data: { instanceId, stepKey, type: 'step.running', actorId, payload: { attempt: updated.attempt } as any } });
    return updated;
  });
}

export async function completeStep(instanceId: string, stepKey: string, output?: unknown, actorId?: string) {
  return prisma.$transaction(async (tx) => {
    const inst = await tx.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
    if (inst.status !== 'RUNNING') throw new Error(`INSTANCE_NOT_RUNNABLE:${inst.status}`);
    const step = await tx.workflowStep.findUniqueOrThrow({ where: { instanceId_stepKey: { instanceId, stepKey } } });
    if (step.status !== 'RUNNING') throw new Error(`STEP_NOT_RUNNING:${step.status}`);
    const updated = await tx.workflowStep.update({ where: { id: step.id }, data: { status: 'COMPLETED', output: (output ?? {}) as any, completedAt: new Date() } });
    await tx.workflowEvent.create({ data: { instanceId, stepKey, type: 'step.completed', actorId, payload: (output ?? {}) as any } });
    const remaining = await tx.workflowStep.count({ where: { instanceId, status: { notIn: ['COMPLETED','SKIPPED'] } } });
    if (remaining === 0) {
      assertTransition(inst.status, 'COMPLETED');
      await tx.workflowInstance.update({ where: { id: instanceId }, data: { status: 'COMPLETED', completedAt: new Date(), currentStep: null, output: (output ?? inst.output ?? {}) as any } });
      await tx.workflowEvent.create({ data: { instanceId, type: 'workflow.completed', actorId } });
      await tx.auditLog.create({ data: { actorId, action: 'workflow.completed', entity: 'workflow_instance', entityId: instanceId, meta: { stepKey } as any } });
    }
    return updated;
  });
}

export async function failStep(instanceId: string, stepKey: string, error: string, actorId?: string) {
  return prisma.$transaction(async (tx) => {
    const inst = await tx.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
    if (!['RUNNING','WAITING_APPROVAL'].includes(inst.status)) throw new Error(`INSTANCE_NOT_FAILABLE:${inst.status}`);
    const step = await tx.workflowStep.findUniqueOrThrow({ where: { instanceId_stepKey: { instanceId, stepKey } } });
    await tx.workflowStep.update({ where: { id: step.id }, data: { status: 'FAILED', error } });
    assertTransition(inst.status, 'FAILED');
    await tx.workflowInstance.update({ where: { id: instanceId }, data: { status: 'FAILED', failedReason: error } });
    await tx.workflowEvent.create({ data: { instanceId, stepKey, type: 'step.failed', actorId, payload: { error } as any } });
    await tx.auditLog.create({ data: { actorId, action: 'workflow.failed', entity: 'workflow_instance', entityId: instanceId, meta: { stepKey, error } as any } });
  });
}

export async function requestApproval(instanceId: string, stepKey: string, action: string, actorId?: string, payload?: unknown) {
  return prisma.$transaction(async (tx) => {
    const inst = await tx.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
    if (inst.status !== 'RUNNING') throw new Error(`INSTANCE_NOT_RUNNABLE:${inst.status}`);
    const step = await tx.workflowStep.findUniqueOrThrow({ where: { instanceId_stepKey: { instanceId, stepKey } } });
    if (step.status !== 'RUNNING') throw new Error(`STEP_NOT_RUNNING:${step.status}`);
    await tx.workflowStep.update({ where: { id: step.id }, data: { status: 'WAITING_APPROVAL' } });
    assertTransition(inst.status, 'WAITING_APPROVAL');
    await tx.workflowInstance.update({ where: { id: instanceId }, data: { status: 'WAITING_APPROVAL' } });
    const approval = await tx.approvalRequest.create({ data: { instanceId, stepKey, action, status: 'PENDING', requestedBy: actorId, payload: (payload ?? {}) as any } });
    await tx.workflowEvent.create({ data: { instanceId, stepKey, type: 'approval.requested', actorId, payload: { approvalId: approval.id, action } as any } });
    await tx.auditLog.create({ data: { actorId, action: 'approval.requested', entity: 'approval_request', entityId: approval.id, meta: { instanceId, stepKey, action } as any } });
    return approval;
  });
}

export async function decideApproval(approvalId: string, decision: 'APPROVED'|'REJECTED', actorId: string, reason?: string) {
  return prisma.$transaction(async (tx) => {
    const approval = await tx.approvalRequest.findUniqueOrThrow({ where: { id: approvalId } });
    if (approval.status !== 'PENDING') throw new Error(`APPROVAL_NOT_PENDING:${approval.status}`);
    const now = new Date();
    // Atomic guard: only one concurrent decider can transition a PENDING approval.
    const claimed = await tx.approvalRequest.updateMany({ where: { id: approvalId, status: 'PENDING' }, data: { status: decision, decidedBy: actorId, decidedAt: now, reason } });
    if (claimed.count !== 1) throw new Error('APPROVAL_NOT_PENDING:CONCURRENT');
    const updated = await tx.approvalRequest.findUniqueOrThrow({ where: { id: approvalId } });
    if (approval.instanceId) {
      const inst = await tx.workflowInstance.findUniqueOrThrow({ where: { id: approval.instanceId } });
      if (decision === 'APPROVED') {
        if (inst.status === 'WAITING_APPROVAL') {
          assertTransition(inst.status, 'RUNNING');
          await tx.workflowInstance.update({ where: { id: inst.id }, data: { status: 'RUNNING' } });
        }
        if (approval.stepKey) {
          await tx.workflowStep.update({ where: { instanceId_stepKey: { instanceId: inst.id, stepKey: approval.stepKey } }, data: { status: 'COMPLETED', completedAt: new Date(), output: { approvedBy: actorId, approvalId } as any } });
        }
        await tx.workflowEvent.create({ data: { instanceId: inst.id, stepKey: approval.stepKey ?? undefined, type: 'approval.approved', actorId, payload: { approvalId } as any } });
      } else {
        // rejection fails workflow safely
        if (approval.stepKey) await tx.workflowStep.update({ where: { instanceId_stepKey: { instanceId: inst.id, stepKey: approval.stepKey } }, data: { status: 'FAILED', error: reason ?? 'REJECTED' } });
        if (inst.status === 'WAITING_APPROVAL') {
          assertTransition(inst.status, 'FAILED');
          await tx.workflowInstance.update({ where: { id: inst.id }, data: { status: 'FAILED', failedReason: reason ?? 'APPROVAL_REJECTED' } });
        }
        await tx.workflowEvent.create({ data: { instanceId: inst.id, stepKey: approval.stepKey ?? undefined, type: 'approval.rejected', actorId, payload: { approvalId, reason } as any } });
      }
    }
    await tx.auditLog.create({ data: { actorId, action: decision === 'APPROVED' ? 'approval.approved' : 'approval.rejected', entity: 'approval_request', entityId: approvalId, meta: { reason } as any } });
    return updated;
  });
}

export async function cancelWorkflowInstance(instanceId: string, actorId?: string, reason?: string) {
  return prisma.$transaction(async (tx) => {
    const inst = await tx.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
    assertTransition(inst.status, 'CANCELLED');
    await tx.workflowInstance.update({ where: { id: instanceId }, data: { status: 'CANCELLED', cancelledAt: new Date(), failedReason: reason } });
    await tx.workflowStep.updateMany({ where: { instanceId, status: { in: ['PENDING','RUNNING','WAITING_APPROVAL'] } }, data: { status: 'CANCELLED' } });
    await tx.workflowEvent.create({ data: { instanceId, type: 'workflow.cancelled', actorId, payload: { reason } as any } });
    await tx.auditLog.create({ data: { actorId, action: 'workflow.cancelled', entity: 'workflow_instance', entityId: instanceId, meta: { reason } as any } });
  });
}
