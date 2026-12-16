# JOB ENGINE (MAAS-03.02)

Status: IMPLEMENTED (core) / ACCEPTANCE IN_PROGRESS

## Komponenten
- Prisma: JobDefinition, JobExecution, DeadLetterJob, SystemSetting
- Engine: `apps/api/src/engine/job-engine.ts`

## Eigenschaften
- Enqueue mit IdempotencyKey (unique, race-safe).
- Atomarer Claim: Postgres `FOR UPDATE SKIP LOCKED`, nur QUEUED + runAfter <= now.
- Lease/Heartbeat/Fencing-Token: state changes require workerId+leaseToken.
- Retry mit exponential backoff; maxAttempts -> DeadLetterJob.
- Lease-Expiry-Reclaim für Crash Recovery.
- Timeout sweep.
- Cancellation (QUEUED/LEASED).
- Kill-Switch (SystemSetting) blockiert neue Claims.
- Concurrency limit (simple per-queue count).

## Limits
- Keine Exactly-once für externe Seiteneffekte; Idempotency/Fencing erforderlich.
- Kein separater Worker-Daemon im MVP; Engine-Funktionen/API bereit.
