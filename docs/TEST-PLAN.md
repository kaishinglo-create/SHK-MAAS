# TEST-PLAN – MAAS

Stand: 2026-12-16 | Status: PLAN_ONLY

## Ebenen
- **Static:** Typecheck, Lint, Format, Dependency Audit (lokal).
- **Unit:** Domain-Regeln, Schema-Validation, Idempotenz, RBAC-Policy, Agent-Policy.
- **Integration:** API+DB, Workflow-Engine, Sync, Adapter-Fixtures.
- **E2E:** Browser (Backoffice), Mobile (Detox/Maestro später), Voice-Fixtures.
- **Ops:** Backup/Restore, Kill-Switch, Healthchecks, Failure-Recovery.

## Pflichtfälle
- Typecheck/Lint/Build grün.
- DB Migration up/down + Seed.
- RBAC/Device-Auth (unauthorized denied).
- Offline-Sync-Konflikte/idempotente Wiederholung.
- Workflow-Idempotenz (keine Doppelbestellung/-rechnung).
- Telefonie-Fixtures inkl. Notfall-Eskalation.
- Großhändler/Hersteller Adapter-Contract-Tests mit Fixtures.
- Rechnungsvalidierung/XRechnung/ZUGFeRD/DATEV (soweit implementiert) + Freigabepflicht.
- STOP/Kill-Switch blockiert Agentenaktionen.
- Backup/Restore-Probelauf.

## Evidence-Regel
Keine erfundenen Testergebnisse. Mock/Fixture-Tests klar als nicht-live markieren.
