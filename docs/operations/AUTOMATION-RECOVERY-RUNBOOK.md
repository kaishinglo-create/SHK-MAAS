# AUTOMATION RECOVERY RUNBOOK

## Kill-Switch
- Aktivieren: POST /system/kill-switch `{ "enabled": true }` (devices:manage). Blockiert neue Claims.
- Deaktivieren: `{ "enabled": false }`.

## Lease Expiry / Crash Recovery
- Abgelaufene LEASED/RUNNING Jobs via `POST /jobs/reclaim-expired` (oder Sweeper) auf QUEUED/DLQ setzen.

## Timeouts
- `POST /jobs/sweep-timeouts` markiert abgelaufene RUNNING Jobs als failed/retry/DLQ.

## Dead Letter
- Jobs mit attempts >= maxAttempts gehen in `DeadLetterJob`. Kein Auto-Replay.

## Audit
- Kill-switch, Approval, Job- und Workflow-Events werden im AuditLog protokolliert.
