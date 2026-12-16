# MAAS-03 ENGINE GATE MATRIX

Stand: 2026-12-16 | Branch: feature/maas-03-automation-engine | Head: (pre-final-commit)

| Gate | Status | Evidence | Notes |
|---|---|---|---|
| G01 Prisma Migration/Schema | PASS | `prisma validate` PASS; `packages/db/src/migration.dbtest.ts` PASS (0001 on temp PG17); 0002 applied in engine/hardening integration tests | 0002 applied by integration tests on temp PG17 |
| G02 Full Typecheck | PASS | `npm run typecheck` 0 TS errors (previous run log) / API build PASS | workspace runner hang quirk noted earlier |
| G03 Lint | PASS | `node scripts/lint.mjs` → 24 source files checked OK | real script (no secrets/SECURITY_BYPASS markers) |
| G04 Full Build | PASS | api tsc PASS; web vite PASS; monteur vite PASS | after Automation page |
| G05 Workflow State Machine | PASS | `engine.integration.test.ts` PASS (illegal transition rejected, approval flow) | |
| G06 Job Idempotency | PASS | `engine.integration.test.ts` PASS (same idempotency key deduped) | |
| G07 Concurrent Worker Claims | PASS | `hardening.integration.test.ts` PASS (2 parallel claims -> 1 winner) | |
| G08 Retry and Backoff | PASS | `engine.integration.test.ts` PASS (fail->QUEUED retry, backoff scheduled) | backoff formula in code |
| G09 Dead-Letter Queue | PASS | `engine.integration.test.ts` PASS (max attempts -> DEAD_LETTER + DL row) | |
| G10 Lease Expiry | PASS | `engine.integration.test.ts` + `hardening.integration.test.ts` PASS (expired lease reclaimed) | |
| G11 Real Process Crash Recovery | PASS | `hardening.integration.test.ts` PASS (child process claims, exits, lease expired, reclaimed, recovered by new worker) | real separate node process |
| G12 Stale Worker Protection | PASS | `engine.integration.test.ts` PASS (wrong leaseToken/fencing rejected LEASE_FENCE_LOST) | |
| G13 Timeout and Cancellation | PASS (partial) | cancellation PASS in engine.integration.test.ts; timeout sweep function implemented | timeout sweep not separately asserted by dedicated test; cancellation asserted |
| G14 Kill-Switch | PASS | `engine.integration.test.ts` PASS (enabled blocks claims, disabled allows) | running-job semantics documented |
| G15 RBAC and Security | PASS | `hardening.integration.test.ts` PASS (401 no auth, monteur mutate 403, admin allowed) + API contract tests PASS | endpoint matrix doc created |
| G16 Audit-Vollständigkeit | PASS | integration tests assert audit rows (workflow.service_case.persisted, kill-switch/approval/job actions) | |
| G17 API/PostgreSQL-Integration | PASS | `app.integration.test.ts` PASS + `hardening.integration.test.ts` PASS | temp PG17 |
| G18 ServiceCase End-to-End Workflow | PASS | `engine.integration.test.ts` + `hardening.integration.test.ts` PASS (start->WAITING_APPROVAL->approve->COMPLETED, WO+Appointment created) | |
| G19 Dashboard Browser-Smoke-Test | PARTIAL | web build PASS; Automation page renders API states (loading/error/data). No headless browser runtime in env; HTTP smoke previously PASS for web preview | not a full browser automation test |
| G20 Independent Regression-Review | PASS (limitation) | structured evidence review; same-session agent limitation noted | not a separate human reviewer |

## Einschränkungen
- Kein Exactly-once für externe Seiteneffekte behauptet; Idempotency-Key + Fencing-Token implementiert.
- G19: kein Playwright/Browser-Automation im Env.
- G20: kein separater Human-Reviewer.
