# CHANGES

## Eigene Änderungen in diesem Lauf (Etappe 1)
- `packages/db/prisma/schema.prisma`: QuoteVersion/QuoteVersionLine + Quote.currentVersionNo + Relationen (additiv).
- `packages/db/prisma/migrations/0007_quote_versions/migration.sql`: additive Migration.
- `apps/api/src/app.ts`: Endpunkte `/quotes/:id/versions`, `/quotes/:id/approve`, `/quotes/:id/versions/:versionId/decision`, `/quotes/:id/versions/:versionId/transfer`; createHash Import.
- `apps/api/src/quote-version.integration.test.ts`: neuer dauerhafter Integrationstest.
- `apps/api/src/quotes.integration.test.ts`: Migrationsliste um 0007 ergänzt (Schema-Kompatibilität).

## Bereits vorhandene (uncommitted, erhalten)
Siehe `git status --short` (umfangreiche bestehende MAAS-Änderungen inkl. Feldflow/Review/Quotes UI/DB/API). Diese wurden erhalten.

## API-Vertrag (neu)
- `POST /quotes/:id/approve` {expectedUpdatedAt} -> eingefrorene INTERNALLY_APPROVED Version (keine Überschreibung alter Versionen).
- `POST /quotes/:id/versions/:versionId/decision` {decision,decisionDate,decisionReference,decisionNote?,expectedVersionStatus} -> ACCEPTED_DOCUMENTED/REJECTED_DOCUMENTED (nur dokumentiert).
- `POST /quotes/:id/versions/:versionId/transfer` {idempotencyKey,expectedVersionStatus:'ACCEPTED_DOCUMENTED'} -> erstellt WorkOrder für Servicefall einmalig; wiederholte/parallel Aufrufe liefern bestehenden WO.
- `GET /quotes/:id/versions` -> Versionen inkl. Linien.

## Migrationen
0001–0006 vorhanden; 0007 additiv hinzugefügt. Keine historischen Migrationen geändert.
