# CHANGELOG – MAAS-Office-AI

## 2026-12-16
- MAAS-00: SHK-Office-Edition-main.zip + CarryOS-main.zip read-only auditiert.
- Audit-Report erstellt: `../MAAS-00-AUDIT.md`.
- Architekturentscheidung freigegeben: Greenfield `maas-office-ai/` mit selektiver Adaption.
- MAAS-01 Planungsgerüst angelegt (Docs + Registry JSONs). Keine Runtime-Implementierung.

## 2026-12-16 (Sprint 2 Start/Fundament)
- Monorepo-Grundgerüst erstellt: apps/api, apps/web, apps/monteur, packages/db/shared/security/integrations/agents/voice.
- Prisma-Schema + initiale SQL-Migration + synthetischer Seed erstellt (Kernmodelle inkl. CallRecord/CallSummary).
- Fastify-API-Skeleton mit Health/Auth(Device-Login)/RBAC/CRUD/Voice-Fixture/Audit-Endpunkten (kein Public Register).
- React/Vite Backoffice-Shell mit Navigation für alle geforderten Bereiche.
- Monteur-PWA-Grundstruktur (Manifest + Shell).
- Rapida voice-ai als Referenz geklont (separat: `../reference/voice-ai`) und Voice-Audit-Dokus erstellt.
- Verifiziert: DB-Migrationstest auf temporärem PostgreSQL 17 PASS. Unit-Subset PASS (roles/integrations). 
- Blockiert: vollständiger Workspace typecheck/build/test durch npm/prisma-engine Download-Stall im Env (B8).

## 2026-12-16 (B8-R2 Recovery & Sprint 2 Verification)
- Recovery-Snapshot + Hashes erstellt (`/tmp/opencode/maas-b8r2/snapshot-20261216-210128`).
- node_modules reversibel ausgelagert (kein Löschen).
- npm install reproduzierbar abgeschlossen (176 pkgs, package-lock.json).
- Real Prisma Client v6.19.3 generiert.
- TS/Lint/Build/Test-Fixes angewendet (db tsconfig, web/monteur types, api guards, voice test fixture, real lint script).
- Gates: DB migration PASS, API+PG integration PASS, unit/contract/security assertions PASS, builds PASS, typecheck 0 errors, lint PASS.
- B8 -> RESOLVED. Sprint 2 -> VERIFIED_PASS (G02/G16 partial notes). Sprint 3 bleibt NOT_STARTED bis Owner-Start.

## 2026-12-16 (MAAS-03.01/03.02 Hardening Slice)
- Workflow+Job Engine Core + Migration 0002 + Automation API + Hardening-Tests.
- Evidence: engine.integration.test.ts PASS, hardening.integration.test.ts PASS (concurrent claims, real process crash recovery, RBAC, E2E workflow API), API build PASS, web build PASS.
- Dashboard Automation page added (real API states, no fake values).
- Gates G01-G18 largely PASS with matrix; G19/G20 partial (no browser automation/separate reviewer).
