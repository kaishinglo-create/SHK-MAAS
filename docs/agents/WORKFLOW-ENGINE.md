# WORKFLOW ENGINE (MAAS-03.01)

Status: IMPLEMENTED (core) / ACCEPTANCE IN_PROGRESS

## Komponenten
- Prisma: WorkflowDefinition, WorkflowVersion, WorkflowInstance, WorkflowStep, WorkflowEvent, ApprovalRequest
- Engine: `apps/api/src/engine/workflow-engine.ts`
- Business Workflow: `apps/api/src/engine/service-case-workflow.ts`

## Eigenschaften
- Zod-validierte Step-Spec (stepKey/name/dependsOn/kind).
- Versionierung: neue Version wird erstellt; bestehende Versionen nicht mutiert.
- Zustandsmaschine mit illegal-transition Guard.
- Step-Dependencies werden vor RUNNING geprüft.
- Approval: WAITING_APPROVAL -> APPROVED => Step COMPLETED + Instance RUNNING; REJECTED => Step/Instance FAILED.
- AuditEvents/AuditLog bei Start/Approval/Completion/Fail/Cancel.

## Limits
- Keine externe Workflow-Plattform.
- Crash-Recovery für in-memory Runner nicht nötig (State in DB); API-Flow ist transaktional pro Schritt.
