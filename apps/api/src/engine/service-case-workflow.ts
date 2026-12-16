import { prisma } from '@maas/db';
import { createWorkflowDefinition, startWorkflowInstance, markStepRunning, completeStep, requestApproval, getWorkflowInstance } from './workflow-engine.js';

export const SERVICE_CASE_WORKFLOW_KEY = 'service-case-intake-v1';

export async function ensureServiceCaseWorkflow() {
  const existing = await prisma.workflowDefinition.findUnique({ where: { key: SERVICE_CASE_WORKFLOW_KEY } });
  if (existing) return existing;
  const { definition } = await createWorkflowDefinition({
    key: SERVICE_CASE_WORKFLOW_KEY,
    name: 'ServiceCase Intake',
    description: 'Deterministischer Testworkflow: Servicefall bis Freigabe und Arbeitsauftrag',
    spec: {
      steps: [
        { stepKey: 'validate_case', name: 'Kunden- und Anlagendaten validieren', dependsOn: [], kind: 'AUTO' },
        { stepKey: 'draft_work_order', name: 'Arbeitsauftragsentwurf erzeugen', dependsOn: ['validate_case'], kind: 'AUTO' },
        { stepKey: 'propose_appointment', name: 'Terminvorschlag erstellen', dependsOn: ['draft_work_order'], kind: 'AUTO' },
        { stepKey: 'approval', name: 'Mitarbeiterfreigabe', dependsOn: ['propose_appointment'], kind: 'APPROVAL' },
        { stepKey: 'persist_work_order', name: 'Freigegebenen Arbeitsauftrag persistieren', dependsOn: ['approval'], kind: 'AUTO' },
        { stepKey: 'write_audit', name: 'Audit-Ereignis schreiben', dependsOn: ['persist_work_order'], kind: 'AUTO' }
      ]
    }
  });
  return definition;
}

export async function runServiceCaseWorkflow(serviceCaseId: string, actorId?: string) {
  await ensureServiceCaseWorkflow();
  const serviceCase = await prisma.serviceCase.findUnique({ where: { id: serviceCaseId }, include: { customer: true, property: true, asset: true } });
  if (!serviceCase) throw new Error('SERVICE_CASE_NOT_FOUND');
  if (!serviceCase.customerId) throw new Error('VALIDATION_CUSTOMER_MISSING');
  // validate data
  const instance = await startWorkflowInstance({ definitionKey: SERVICE_CASE_WORKFLOW_KEY, businessKey: serviceCaseId, input: { serviceCaseId }, actorId });

  await markStepRunning(instance.id, 'validate_case', actorId);
  await completeStep(instance.id, 'validate_case', { customerId: serviceCase.customerId, propertyId: serviceCase.propertyId, assetId: serviceCase.assetId }, actorId);

  await markStepRunning(instance.id, 'draft_work_order', actorId);
  const draft = { serviceCaseId, summary: `Entwurf für ${serviceCase.title}`, status: 'PLANNED' };
  await completeStep(instance.id, 'draft_work_order', draft, actorId);

  await markStepRunning(instance.id, 'propose_appointment', actorId);
  const proposal = { startAt: new Date(Date.now()+86400000).toISOString(), endAt: new Date(Date.now()+90000000).toISOString(), status: 'PROPOSED' };
  await completeStep(instance.id, 'propose_appointment', proposal, actorId);

  await markStepRunning(instance.id, 'approval', actorId);
  await requestApproval(instance.id, 'approval', 'work_order_approval', actorId, { serviceCaseId, draft, proposal });

  return getWorkflowInstance(instance.id);
}

export async function finalizeApprovedServiceCaseWorkflow(instanceId: string, actorId: string) {
  const inst = await getWorkflowInstance(instanceId);
  if (!inst) throw new Error('INSTANCE_NOT_FOUND');
  if (inst.status !== 'RUNNING') throw new Error(`INSTANCE_NOT_RUNNABLE:${inst.status}`);
  const approvalStep = inst.steps.find(s => s.stepKey === 'approval');
  if (!approvalStep || approvalStep.status !== 'COMPLETED') throw new Error('APPROVAL_STEP_NOT_APPROVED');
  const draftStep = inst.steps.find(s => s.stepKey === 'draft_work_order');
  const proposalStep = inst.steps.find(s => s.stepKey === 'propose_appointment');
  const input = (inst.input as any) || {};
  const serviceCaseId = input.serviceCaseId;
  const draft = (draftStep?.output as any) || {};
  const proposal = (proposalStep?.output as any) || {};

  await markStepRunning(instanceId, 'persist_work_order', actorId);
  const wo = await prisma.workOrder.create({ data: { serviceCaseId, status: 'PLANNED', summary: draft.summary ?? 'Freigegebener Arbeitsauftrag' } });
  await prisma.appointment.create({ data: { workOrderId: wo.id, startAt: new Date(proposal.startAt), endAt: new Date(proposal.endAt), status: 'PROPOSED', notes: 'Aus Workflow-Freigabe' } });
  await completeStep(instanceId, 'persist_work_order', { workOrderId: wo.id }, actorId);

  await markStepRunning(instanceId, 'write_audit', actorId);
  await prisma.auditLog.create({ data: { actorId, action: 'workflow.service_case.persisted', entity: 'work_order', entityId: wo.id, meta: { instanceId, serviceCaseId } as any } });
  await completeStep(instanceId, 'write_audit', { workOrderId: wo.id }, actorId);

  return getWorkflowInstance(instanceId);
}
