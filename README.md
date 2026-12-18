# MAAS-Office-AI

Eigenständiges, local-first KI-Betriebssystem für den SHK-Betrieb Maas (Single Company Edition).

## Status
- MAAS-00 Audit: abgeschlossen (siehe `../MAAS-00-AUDIT.md`)
- Architekturentscheidung: **freigegeben** (Greenfield, selektive Adaption aus CarryOS/SHK)
- Implementierung: **nicht gestartet** (dieser Stand = MAAS-01 Planungs-/Gerüstphase)

## Leitplanken
- Keine UGC-Integration. Keine SaaS-Abos/Stripe/NextAuth-Pflicht. Keine Cloud-LLM-Pflicht.
- Local-first, DSGVO-orientiert, nachvollziehbare Freigaben/Audit-Logs.
- Keine kostenpflichtigen Aktionen, keine Deployments, keine echten Bestellungen/Rechnungen ohne Freigabe.
- Originalquellen bleiben unverändert.

## Struktur
- `docs/` Planungs- und Betriebsdokumente
- `registry/` maschinenlesbare Roadmap/Agent/API/Test/Blocker-Register
- `apps/` (geplant) api/web/mobile
- `packages/` (geplant) domain/db/agent-runtime/integrations

## Start / Build / Migration (lokal)

Voraussetzung: vorhandene lokale Abhängigkeiten (`node_modules` vorhanden), PostgreSQL lokal verfügbar, keine Installation/kein Deployment in diesem Lauf.

- API dev: `npm run dev:api`
- Web dev: `npm run dev:web`
- Monteur dev: `npm run -w @maas/monteur dev`
- Build (alle Workspaces): `npm run build`
- Typecheck (alle Workspaces): `npm run typecheck`
- Lint: `npm run lint`
- Tests (Workspace): `npm run test` (oder gezielt per `node --import tsx --test apps/api/src/<test>.integration.test.ts`)
- DB Client: `npm run db:generate`
- Migrationen (dev): `npm run db:migrate`
- Seed: `npm run db:seed`

Migrationen liegen unter `packages/db/prisma/migrations/` (0001–0011). Für reale Prüfungen isolierte Test-DB verwenden (kein produktiver DB-Zugriff).

## Dateiinventar (dieser Restlücken-Lauf)
- Geändert: `apps/monteur/src/App.tsx` (Material Verbrauch/Rückgabe im Auftragsdetail, feste Auftragsbindung, Idempotenz bei unklarem Ausgang, Lade/Leer/Fehler).
- Geändert: `apps/api/src/app.ts` (Wareneingang-Idempotenz-Konflikt bei abweichender Eingabe; Rückgabe-Quellzeile FOR UPDATE gegen Parallel-Überrückgabe).
- Neu: `apps/api/src/material-rollback.integration.test.ts` (Rollback/Fault-Injection real PostgreSQL, Materialbewegung + Wareneingang).
- Neu: `apps/api/src/core-flow-003.integration.test.ts` (zusammenhängender API/DB-Nachweis inkl. Zahlungsseparatfall).
- Geändert: `apps/api/src/material-ledger.integration.test.ts` (paralleler Verbrauch + parallele Rückgaben).
- Geändert: `apps/api/src/material-receipt.integration.test.ts` (Idempotenz-Konflikt bei abweichender Eingabe + parallele Teilwareneingänge).
- Testpflege: `apps/api/src/payment-record.integration.test.ts`, `apps/api/src/invoice-draft.integration.test.ts`, `apps/api/src/payment-reversal.integration.test.ts`, `apps/api/src/quote-version.integration.test.ts` auf Migrationsstand 0001–0011 vereinheitlicht.
- Aktualisiert: `docs/planning/MAAS-LOCAL-CORE-MASTER-001.md` (Status/Blocker/Nachweise), `README.md` (Betrieb/Inventar).
