# OPERATIONS (lokal)

## Voraussetzungen
- Node/npm (vorhanden), PostgreSQL 17 Binaries unter `/usr/lib/postgresql/17/bin` (vorhanden).
- Keine produktive DB/keine echten Daten.

## Konfiguration
- `.env.example` als Vorlage; Secrets lokal setzen (keine echten Secrets committen). API validiert Konfiguration fail-fast.

## Build/Migration/Start (lokal)
```bash
npm run -w @maas/shared build
npm run -w @maas/db generate
npm run -w @maas/api build
npm run -w @maas/web build
npm run -w @maas/monteur build
# DB: nur isolierte/gewollte lokale DB migrieren (SQL in packages/db/prisma/migrations/*.sql in Reihenfolge)
# API: npm run -w @maas/api dev (erfordert gültige env)
```

## Backup/Restore (synthetisch geprüft)
- Praktisch geprüft auf isolierter Temp-DB (0001–0007 angewendet, synthetische Daten):
  - `pg_dump -Fc -d maas_src -f backup.dump`
  - `createdb maas_restore` (separates Ziel)
  - `pg_restore --no-owner --no-privileges -d maas_restore backup.dump`
  - Ergebnis: Role/User/Customer/ServiceCase/Quote Counts identisch (1/1/1/1/1).
- Keine bestehende Datenbank überschrieben. Restore nur in separates Ziel.

## Tests (seriell, isolierte Temp-DBs)
- `node --import tsx --test apps/api/src/quotes.integration.test.ts` PASS
- `node --import tsx --test apps/api/src/quote-version.integration.test.ts` PASS
- weitere vorhandene Integrationstests nach Bedarf seriell.
