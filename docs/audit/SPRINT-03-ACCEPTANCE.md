# SPRINT-03-ACCEPTANCE

Stand: 2026-12-16
Status: **IN_PROGRESS (03.01/03.02 core implemented, not fully accepted)**

## Implementiert (lokal, verifiziert)
- Prisma schema + migration `0002_workflow_job_engine` (WorkflowDefinition/Version/Instance/Step/Event, ApprovalRequest, JobDefinition/Execution, DeadLetterJob, SystemSetting).
- Job Engine: idempotency key, atomic claim (`FOR UPDATE SKIP LOCKED`), lease/heartbeat/fencing token, retry+exponential backoff, DLQ, timeout sweep, lease-expiry reclaim, cancellation, kill-switch.
- Workflow Engine: Zod spec, persisted state machine, dependency checks, approval wait state, audit events, illegal transition guard.
- ServiceCase Workflow (deterministisch): validate -> draft work order -> propose appointment -> approval wait -> persist approved WO+appointment -> audit -> complete.
- API endpoints: /automation/overview, /workflows/*, /approvals/:id/decide, /jobs/*, /system/kill-switch.

## Verifizierte Gates (dieser Slice)
- G03-ENGINE-INT-001: **PASS** (temp PostgreSQL 17) – idempotency, atomic claim, stale-worker fencing rejection, retry->DLQ, lease expiry reclaim, kill-switch block/unblock, cancellation, approval workflow, full service-case workflow completion with WO+appointment+audit.
- API build: **PASS**.

## Noch offen / nicht als PASS markiert
- G01 migration gate formal report, G05-G16/G19/G20 vollständige Einzel-Evidenzmatrix.
- RBAC endpoint tests für alle neuen Endpoints (teilweise durch bestehende Muster, nicht separat ausgeführt).
- Dashboard UI (Automation-Übersicht) noch nicht implementiert.
- Crash-Recovery als echter Prozessabsturz-Test nicht separat ausgeführt (Lease-Expiry-Reclaim getestet).
- Independent regression review.
- Docs WORKFLOW-ENGINE.md / JOB-ENGINE.md / ARCHITECTURE update.

## Nächster Schritt
Dashboard-UI + fehlende Gate-Tests + Docs aktualisieren, dann MAAS-03.01/03.02 Abnahmegate.
