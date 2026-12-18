import { prisma } from '@maas/db';
import { createHash } from 'node:crypto';
import { workflowSpecSchema, getWorkflowInstance } from './workflow-engine.js';

export const SERVICE_CASE_WORKFLOW_KEY = 'service-case-intake-v1';

export class WorkflowStartConflictError extends Error {
  code = 'WORKFLOW_START_CONFLICT' as const;
  constructor(message = 'WORKFLOW_START_CONFLICT') {
    super(message);
    this.name = 'WorkflowStartConflictError';
  }
}

function hashStartInput(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

const SERVICE_CASE_SPEC = {
  steps: [
    { stepKey: 'validate_case', name: 'Kunden- und Anlagendaten validieren', dependsOn: [], kind: 'AUTO' },
    { stepKey: 'draft_work_order', name: 'Arbeitsauftragsentwurf erzeugen', dependsOn: ['validate_case'], kind: 'AUTO' },
    { stepKey: 'propose_appointment', name: 'Terminvorschlag erstellen', dependsOn: ['draft_work_order'], kind: 'AUTO' },
    { stepKey: 'approval', name: 'Mitarbeiterfreigabe', dependsOn: ['propose_appointment'], kind: 'APPROVAL' },
    { stepKey: 'persist_work_order', name: 'Freigegebenen Arbeitsauftrag persistieren', dependsOn: ['approval'], kind: 'AUTO' },
    { stepKey: 'write_audit', name: 'Audit-Ereignis schreiben', dependsOn: ['persist_work_order'], kind: 'AUTO' }
  ]
} as const;

export async function ensureServiceCaseWorkflow() {
  const existing = await prisma.workflowDefinition.findUnique({ where: { key: SERVICE_CASE_WORKFLOW_KEY } });
  if (existing) return existing;
  const spec = workflowSpecSchema.parse(SERVICE_CASE_SPEC);
  const checksum = hashStartInput(spec);
  return prisma.$transaction(async (tx) => {
    const def = await tx.workflowDefinition.create({ data: { key: SERVICE_CASE_WORKFLOW_KEY, name: 'ServiceCase Intake', description: 'Deterministischer Testworkflow: Servicefall bis Freigabe und Arbeitsauftrag' } });
    await tx.workflowVersion.create({ data: { definitionId: def.id, version: 1, spec: spec as any, checksum } });
    return def;
  });
}

export type StartServiceCaseWorkflowOptions = {
  idempotencyKey?: string;
};

export async function runServiceCaseWorkflow(serviceCaseId: string, actorId?: string, opts: StartServiceCaseWorkflowOptions = {}) {
  const def = await ensureServiceCaseWorkflow();
  const version = await prisma.workflowVersion.findFirstOrThrow({ where: { definitionId: def.id }, orderBy: { version: 'desc' } });
  const spec = workflowSpecSchema.parse(version.spec);

  // Semantic start input: the workflow definition + service case identity.
  // (Caller auth is enforced at the API route before this function.)
  const semanticInput = { workflowKey: SERVICE_CASE_WORKFLOW_KEY, serviceCaseId };
  const inputHash = hashStartInput(semanticInput);
  const idempotencyKey = opts.idempotencyKey?.trim() || undefined;

  // Fast-path for idempotent retries: return existing result when same key+same input.
  if (idempotencyKey) {
    const existing = await prisma.workflowInstance.findUnique({
      where: { definitionId_idempotencyKey: { definitionId: def.id, idempotencyKey } }
    });
    if (existing) {
      if (existing.inputHash !== inputHash) throw new WorkflowStartConflictError();
      return getWorkflowInstance(existing.id);
    }
  }

  const runTx = async () => prisma.$transaction(async (tx) => {
      // Re-check inside transaction for race safety.
      if (idempotencyKey) {
        const existing = await tx.workflowInstance.findUnique({
          where: { definitionId_idempotencyKey: { definitionId: def.id, idempotencyKey } }
        });
        if (existing) {
          if (existing.inputHash !== inputHash) throw new WorkflowStartConflictError();
          return existing.id;
        }
      }

      const serviceCase = await tx.serviceCase.findUnique({ where: { id: serviceCaseId }, include: { customer: true, property: true, asset: true } });
      if (!serviceCase) throw new Error('SERVICE_CASE_NOT_FOUND');
      if (!serviceCase.customerId) throw new Error('VALIDATION_CUSTOMER_MISSING');

      const instance = await tx.workflowInstance.create({
        data: {
          definitionId: def.id,
          versionId: version.id,
          status: 'RUNNING',
          businessKey: serviceCaseId,
          idempotencyKey,
          inputHash,
          input: { serviceCaseId } as any,
          context: {} as any,
          startedAt: new Date()
        }
      });

      for (const s of spec.steps) {
        await tx.workflowStep.create({ data: { instanceId: instance.id, stepKey: s.stepKey, name: s.name, status: 'PENDING', dependsOn: s.dependsOn as any } });
      }
      await tx.workflowEvent.create({ data: { instanceId: instance.id, type: 'workflow.started', payload: { definitionKey: SERVICE_CASE_WORKFLOW_KEY, version: version.version, idempotencyKey: idempotencyKey ?? null } as any, actorId } });
      await tx.auditLog.create({ data: { actorId, action: 'workflow.started', entity: 'workflow_instance', entityId: instance.id, meta: { definitionKey: SERVICE_CASE_WORKFLOW_KEY, version: version.version, idempotencyKey: idempotencyKey ?? null } as any } });

      const now = () => new Date();
      const markRunning = async (stepKey: string) => {
        const step = await tx.workflowStep.findUniqueOrThrow({ where: { instanceId_stepKey: { instanceId: instance.id, stepKey } } });
        const deps = (step.dependsOn as any as string[]) || [];
        if (deps.length) {
          const depSteps = await tx.workflowStep.findMany({ where: { instanceId: instance.id, stepKey: { in: deps } } });
          if (!(depSteps.length === deps.length && depSteps.every((d) => d.status === 'COMPLETED'))) throw new Error('STEP_DEPENDENCIES_NOT_MET');
        }
        await tx.workflowStep.update({ where: { id: step.id }, data: { status: 'RUNNING', startedAt: step.startedAt ?? now(), attempt: { increment: 1 } } });
        await tx.workflowInstance.update({ where: { id: instance.id }, data: { currentStep: stepKey } });
        await tx.workflowEvent.create({ data: { instanceId: instance.id, stepKey, type: 'step.running', actorId, payload: { attempt: (step.attempt ?? 0) + 1 } as any } });
      };
      const complete = async (stepKey: string, output: unknown) => {
        const step = await tx.workflowStep.findUniqueOrThrow({ where: { instanceId_stepKey: { instanceId: instance.id, stepKey } } });
        await tx.workflowStep.update({ where: { id: step.id }, data: { status: 'COMPLETED', output: (output ?? {}) as any, completedAt: now() } });
        await tx.workflowEvent.create({ data: { instanceId: instance.id, stepKey, type: 'step.completed', actorId, payload: (output ?? {}) as any } });
      };

      // validate_case
      await markRunning('validate_case');
      await complete('validate_case', { customerId: serviceCase.customerId, propertyId: serviceCase.propertyId, assetId: serviceCase.assetId });

      // draft_work_order
      await markRunning('draft_work_order');
      const draft = { serviceCaseId, summary: `Entwurf für ${serviceCase.title}`, status: 'PLANNED' };
      await complete('draft_work_order', draft);

      // propose_appointment
      await markRunning('propose_appointment');
      const proposal = { startAt: new Date(Date.now() + 86400000).toISOString(), endAt: new Date(Date.now() + 90000000).toISOString(), status: 'PROPOSED' };
      await complete('propose_appointment', proposal);

      // approval (WAITING_APPROVAL)
      await markRunning('approval');
      const approvalStep = await tx.workflowStep.findUniqueOrThrow({ where: { instanceId_stepKey: { instanceId: instance.id, stepKey: 'approval' } } });
      await tx.workflowStep.update({ where: { id: approvalStep.id }, data: { status: 'WAITING_APPROVAL' } });
      await tx.workflowInstance.update({ where: { id: instance.id }, data: { status: 'WAITING_APPROVAL' } });
      const approval = await tx.approvalRequest.create({ data: { instanceId: instance.id, stepKey: 'approval', action: 'work_order_approval', status: 'PENDING', requestedBy: actorId, payload: { serviceCaseId, draft, proposal } as any } });
      await tx.workflowEvent.create({ data: { instanceId: instance.id, stepKey: 'approval', type: 'approval.requested', actorId, payload: { approvalId: approval.id, action: 'work_order_approval' } as any } });
      await tx.auditLog.create({ data: { actorId, action: 'approval.requested', entity: 'approval_request', entityId: approval.id, meta: { instanceId: instance.id, stepKey: 'approval', action: 'work_order_approval' } as any } });

      return instance.id;
    }, { isolationLevel: 'Serializable' });

  try {
    const instanceId = await runTx();
    return getWorkflowInstance(instanceId);
  } catch (e: any) {
    // DB-enforced idempotency: unique constraint race or serialization conflict => resolve by key.
    if (idempotencyKey && (e?.code === 'P2002' || e?.code === 'P2034')) {
      const existing = await prisma.workflowInstance.findUnique({
        where: { definitionId_idempotencyKey: { definitionId: def.id, idempotencyKey } }
      });
      if (existing) {
        if (existing.inputHash !== inputHash) throw new WorkflowStartConflictError();
        return getWorkflowInstance(existing.id);
      }
      // P2034 but no existing row visible yet: one safe retry.
      if (e?.code === 'P2034') {
        const instanceId = await runTx();
        return getWorkflowInstance(instanceId);
      }
    }
    throw e;
  }
}

export class WorkflowRecoveryError extends Error {
  code: string;
  statusCode: number;
  constructor(code: string, statusCode = 409) {
    super(code);
    this.name = 'WorkflowRecoveryError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function isFinalizedServiceCaseInstance(inst: any) {
  const persist = inst.steps?.find((s: any) => s.stepKey === 'persist_work_order');
  const audit = inst.steps?.find((s: any) => s.stepKey === 'write_audit');
  return inst.status === 'COMPLETED' && persist?.status === 'COMPLETED' && audit?.status === 'COMPLETED';
}

/**
 * Finalize/recover an already-approved service-case workflow.
 * - Only allowed when approval is APPROVED and workflow is in the recoverable RUNNING/pending-finalization state.
 * - Idempotent: if already fully finalized, returns existing result without new side effects.
 * - Atomic: WO+appointment+step completion+audit+workflow completion commit together.
 * - Concurrency-safe: DB transaction + conditional state checks prevent duplicate side effects.
 */
export async function finalizeApprovedServiceCaseWorkflow(instanceId: string, actorId: string, opts?: { respectKillSwitch?: boolean }) {
  if (opts?.respectKillSwitch) {
    const { getKillSwitch } = await import('./job-engine.js');
    if (await getKillSwitch()) throw new WorkflowRecoveryError('KILL_SWITCH_ACTIVE', 409);
  }

  // Pre-read for idempotent completed return (no mutation).
  const pre = await getWorkflowInstance(instanceId);
  if (!pre) throw new WorkflowRecoveryError('INSTANCE_NOT_FOUND', 404);
  if (isFinalizedServiceCaseInstance(pre)) return pre;

  // Validate recoverable state before mutating.
  const preApproval = pre.approvals?.find((a: any) => a.stepKey === 'approval' && a.action === 'work_order_approval');
  if (!preApproval || preApproval.status !== 'APPROVED') {
    // Explicitly reject pending/rejected/cancelled/missing approval.
    throw new WorkflowRecoveryError(`APPROVAL_NOT_APPROVED:${preApproval?.status ?? 'MISSING'}`, 409);
  }
  if (pre.status !== 'RUNNING') {
    throw new WorkflowRecoveryError(`INSTANCE_NOT_RECOVERABLE:${pre.status}`, 409);
  }
  const preApprovalStep = pre.steps?.find((s: any) => s.stepKey === 'approval');
  const prePersist = pre.steps?.find((s: any) => s.stepKey === 'persist_work_order');
  const preAudit = pre.steps?.find((s: any) => s.stepKey === 'write_audit');
  if (preApprovalStep?.status !== 'COMPLETED') throw new WorkflowRecoveryError('APPROVAL_STEP_NOT_APPROVED', 409);
  if (!prePersist || !preAudit) throw new WorkflowRecoveryError('WORKFLOW_STEPS_MISSING', 409);
  if (prePersist.status !== 'PENDING' || preAudit.status !== 'PENDING') {
    // Contradictory/partial unknown state (not cleanly pending, not fully completed).
    throw new WorkflowRecoveryError(`FINALIZATION_STATE_INVALID:${prePersist.status}/${preAudit.status}`, 409);
  }

  try {
    await prisma.$transaction(async (tx) => {
      // Re-read inside tx for consistency / concurrency guard.
      const cur = await tx.workflowInstance.findUnique({ where: { id: instanceId }, include: { steps: true, approvals: true } });
      if (!cur) throw new WorkflowRecoveryError('INSTANCE_NOT_FOUND', 404);

      const persist = cur.steps.find((s) => s.stepKey === 'persist_work_order');
      const auditStep = cur.steps.find((s) => s.stepKey === 'write_audit');
      const apprStep = cur.steps.find((s) => s.stepKey === 'approval');
      const approvalRow = cur.approvals.find((a) => a.stepKey === 'approval' && a.action === 'work_order_approval');

      // Idempotent completed return inside tx (concurrent caller may have finished).
      if (cur.status === 'COMPLETED' && persist?.status === 'COMPLETED' && auditStep?.status === 'COMPLETED') {
        return;
      }

      if (!approvalRow || approvalRow.status !== 'APPROVED') throw new WorkflowRecoveryError(`APPROVAL_NOT_APPROVED:${approvalRow?.status ?? 'MISSING'}`, 409);
      if (cur.status !== 'RUNNING') throw new WorkflowRecoveryError(`INSTANCE_NOT_RECOVERABLE:${cur.status}`, 409);
      if (!apprStep || apprStep.status !== 'COMPLETED') throw new WorkflowRecoveryError('APPROVAL_STEP_NOT_APPROVED', 409);
      if (!persist || !auditStep) throw new WorkflowRecoveryError('WORKFLOW_STEPS_MISSING', 409);
      if (persist.status !== 'PENDING' || auditStep.status !== 'PENDING') {
        throw new WorkflowRecoveryError(`FINALIZATION_STATE_INVALID:${persist.status}/${auditStep.status}`, 409);
      }

      const draftStep = cur.steps.find((s) => s.stepKey === 'draft_work_order');
      const proposalStep = cur.steps.find((s) => s.stepKey === 'propose_appointment');
      const input = (cur.input as any) || {};
      const serviceCaseId = input.serviceCaseId;
      const draft = (draftStep?.output as any) || {};
      const proposal = (proposalStep?.output as any) || {};

      // mark persist running
      await tx.workflowStep.update({ where: { id: persist.id }, data: { status: 'RUNNING', startedAt: persist.startedAt ?? new Date(), attempt: { increment: 1 } } });
      await tx.workflowInstance.update({ where: { id: instanceId }, data: { currentStep: 'persist_work_order' } });
      await tx.workflowEvent.create({ data: { instanceId, stepKey: 'persist_work_order', type: 'step.running', actorId } });

      const wo = await tx.workOrder.create({ data: { serviceCaseId, status: 'PLANNED', summary: draft.summary ?? 'Freigegebener Arbeitsauftrag' } });
      await tx.appointment.create({ data: { workOrderId: wo.id, startAt: new Date(proposal.startAt), endAt: new Date(proposal.endAt), status: 'PROPOSED', notes: 'Aus Workflow-Freigabe' } });
      await tx.workflowStep.update({ where: { id: persist.id }, data: { status: 'COMPLETED', output: { workOrderId: wo.id } as any, completedAt: new Date() } });
      await tx.workflowEvent.create({ data: { instanceId, stepKey: 'persist_work_order', type: 'step.completed', actorId, payload: { workOrderId: wo.id } as any } });

      // audit step
      await tx.workflowStep.update({ where: { id: auditStep.id }, data: { status: 'RUNNING', startedAt: auditStep.startedAt ?? new Date(), attempt: { increment: 1 } } });
      await tx.workflowInstance.update({ where: { id: instanceId }, data: { currentStep: 'write_audit' } });
      await tx.workflowEvent.create({ data: { instanceId, stepKey: 'write_audit', type: 'step.running', actorId } });
      await tx.auditLog.create({ data: { actorId, action: 'workflow.service_case.persisted', entity: 'work_order', entityId: wo.id, meta: { instanceId, serviceCaseId, recovered: Boolean((opts as any)?.recovery) } as any } });
      await tx.workflowStep.update({ where: { id: auditStep.id }, data: { status: 'COMPLETED', output: { workOrderId: wo.id } as any, completedAt: new Date() } });
      await tx.workflowEvent.create({ data: { instanceId, stepKey: 'write_audit', type: 'step.completed', actorId, payload: { workOrderId: wo.id } as any } });

      // complete workflow (only if no remaining non-completed/skipped)
      const remaining = await tx.workflowStep.count({ where: { instanceId, status: { notIn: ['COMPLETED', 'SKIPPED'] } } });
      if (remaining === 0) {
        await tx.workflowInstance.update({ where: { id: instanceId }, data: { status: 'COMPLETED', completedAt: new Date(), currentStep: null, output: { workOrderId: wo.id } as any } });
        await tx.workflowEvent.create({ data: { instanceId, type: 'workflow.completed', actorId } });
        await tx.auditLog.create({ data: { actorId, action: 'workflow.completed', entity: 'workflow_instance', entityId: instanceId, meta: { workOrderId: wo.id, recovered: Boolean((opts as any)?.recovery) } as any } });
      }
    }, { isolationLevel: 'Serializable' });
  } catch (e: any) {
    // Concurrent finalization/recovery: serialization conflict means tx rolled back; return existing result if already finalized.
    if (e?.code === 'P2034') {
      const after = await getWorkflowInstance(instanceId);
      if (after && isFinalizedServiceCaseInstance(after)) return after;
    }
    throw e;
  }

  return getWorkflowInstance(instanceId);
}

export async function recoverApprovedServiceCaseWorkflow(instanceId: string, actorId: string) {
  return finalizeApprovedServiceCaseWorkflow(instanceId, actorId, { respectKillSwitch: true, recovery: true } as any);
}
