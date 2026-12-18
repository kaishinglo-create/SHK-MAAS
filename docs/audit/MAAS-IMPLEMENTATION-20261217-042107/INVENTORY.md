# MAAS Implementation Audit — Inventory

## Projektzuordnung / Repo-Metadaten
- Arbeitsverzeichnis: `/home/kaishinglo/maas-office-ai`
- Git-Root: `/home/kaishinglo/maas-office-ai`
- Remote: `origin /tmp/opencode/shk-maas-remote` (lokaler Pfad; kein GitHub-Beleg)
- Branch: `feature/maas-03-automation-engine`
- HEAD: `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e`
- Worktrees: nur dieses Worktree (`/home/kaishinglo/maas-office-ai`)
- Lokale Branches: `feature/maas-03-automation-engine`, `master`
- Stashes: keine
- Git-Status (Start/Ende): nur vorbestehende ungetrackte `docs/architecture/`, `docs/infrastructure/`

## Anwendungen / Packages / Sprachen
- Monorepo (npm workspaces), Node `>=22`, TypeScript (`"type":"module"`).
- Apps:
  - `apps/api` (`@maas/api`): Fastify 5, Zod, Prisma-Client, Node test runner + tsx.
  - `apps/web` (`@maas/web`): React 19, Vite 6, React Router 7.
  - `apps/monteur` (`@maas/monteur`): React 19, Vite 6 (kein Router).
- Packages:
  - `packages/db` (`@maas/db`): Prisma 6.6, PostgreSQL-Schema + Migrationen + Seed.
  - `packages/shared` (`@maas/shared`): Rollen/RBAC + Zod-Schemas.
  - `packages/security` (`@maas/security`): jose JWT, Permission-Guard.
  - `packages/voice` (`@maas/voice`): CallEvent-Schema + FixtureVoiceProvider.
  - `packages/integrations` (`@maas/integrations`): Fixture Supplier/Manufacturer Adapter.
  - `packages/agents` (`@maas/agents`): Agent-Contracts/Registry (kein Runtime-Executor).
- Keine Python-Komponenten im Repo gefunden (kein `.py` im Produktcode-Inventar; nur Node/TS/JSON/MD/SQL/HTML/CSS).

## Frontend (Ist)
- Web (`apps/web/src/App.tsx`): Sidebar-Navigation für 15 Bereiche (Geschäftsführung, Backoffice, Kunden, Objekte/Anlagen, Aufträge, Termine, Disposition, Automation, Material, Großhändler/Hersteller, Telefon, Dokumente, Agenten, System, Audit/Datenschutz).
- Fast alle Seiten sind statische Platzhalter über `simple()` mit "Grundstruktur angelegt".
- `Automation` (`apps/web/src/pages/Automation.tsx`) lädt `GET /automation/overview` mit Token aus `localStorage` (`maas_token`) und zeigt Fehlerzustand; keine Login-/Formular-UI.
- Monteur (`apps/monteur/src/App.tsx`): statische Liste (Tagesaufträge, Kunden/Objekt, Checkliste, Materialbedarf Entwurf, Statusmeldung, Offline-Hinweis geplant).
- PWA-Artefakte: `apps/monteur/public/manifest.webmanifest` + dist-Manifest vorhanden; kein Service-Worker-Code im Source. Frühere Evidenznotiz (Registry): `/sw.js` nur SPA-Fallback.

## Backend (Ist)
- `apps/api/src/app.ts`:
  - `GET /health`, `GET /health/ready` (DB-Query).
  - Auth: `POST /auth/register` -> 404; `POST /auth/device/enroll`; `POST /auth/login` (device+password+JWT).
  - CRUD: `/customers`, `/properties`, `/assets`, `/service-cases`, `/work-orders`, `/appointments`, `/materials`, `/suppliers`, `/manufacturers`.
  - Voice: `GET /voice/calls`, `POST /voice/events/call-started`, `POST /voice/events/call-ended` (persistiert CallRecord/CallSummary).
  - Audit: `GET /audit-logs`.
  - Automation: `/automation/overview`, `/workflows/instances`, `/workflows/instances/:id`, `/workflows/service-case/:serviceCaseId/start`, `/approvals/:id/decide`, `/jobs`, `/jobs/dead-letter`, `/jobs/enqueue`, `/jobs/:id/cancel`, `/jobs/reclaim-expired`, `/jobs/sweep-timeouts`, `/system/kill-switch` GET/POST.
- Engine:
  - `workflow-engine.ts`: Zustandsmaschine, Step-Abhängigkeiten, Approval-Request/Decision, Audit-Events, Transaktionsbasierte Updates.
  - `job-engine.ts`: Queue/Lease/Heartbeat/Retry/Backoff/Dead-Letter/Timeout-Sweep/Reclaim/Kill-Switch/Cancel/Idempotenz.
  - `service-case-workflow.ts`: deterministischer Workflow "ServiceCase Intake" (validate -> draft WO -> propose appointment -> approval -> persist WO+appointment -> audit).

## Datenmodell / Migrationen
- `packages/db/prisma/schema.prisma`: User/Role/Device, Customer/Property/Asset, ServiceCase/WorkOrder/Appointment, Material/Supplier/Manufacturer, CallRecord/CallSummary, AuditLog, WorkflowDefinition/Version/Instance/Step/Event, ApprovalRequest, JobDefinition/Execution, DeadLetterJob, SystemSetting.
- Migrationen: `0001_init`, `0002_workflow_job_engine`.
- Kein Datenmodell für Angebote, Rechnungen, Zahlungen, Mahnungen, Wareneingang, Lagerbestand, Reservierungen, Bestellungen, Dokumentversionen, DATEV/XRechnung-Exporte.

## Tests / Skripte / CI
- Root-Skripte: build/typecheck/lint/test/test:unit/test:integration/test:db/dev:api/dev:web.
- Tests vorhanden: 13 Testdateien (API unit/integration/engine/security, web/monteur smoke, package tests, db migration dbtest).
- Kein CI-Workflow (`.github/workflows` nicht vorhanden).
- Lint ist einfacher statischer Check (`scripts/lint.mjs`), kein ESLint/Prettier.

## Dokumentation / Register
- Planung/Status: `README.md`, `docs/MASTER-ROADMAP.md`, `docs/BLOCKERS.md`, `docs/API-INVENTORY.md`, `docs/TEST-PLAN.md`, `docs/ARCHITECTURE.md`, `docs/agents/*`, `docs/voice/*`, `docs/security/*`, `docs/audit/*`, `registry/*.json`.
- Auffälligkeit: README/Roadmap/API-Registry teils veraltet (z.B. README "Implementierung nicht gestartet", API-Registry "NOT_STARTED" trotz vorhandener Endpunkte).
