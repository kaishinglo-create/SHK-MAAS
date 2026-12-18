# TEST-INSTALLATION-RUNBOOK (reproduzierbar, lokal)

## Ziel
Reproduzierbare lokale Testinstallation des bestehenden MAAS-Kerns (ohne Produktions-/Deploy-Anspruch).

## Voraussetzungen (aus Projekt abgeleitet)
- Linux/macOS mit Node.js (CI/Repo aktuell geprüft mit Node v22.x) und npm.
- PostgreSQL 17 lokal verfügbar (`initdb/psql/pg_ctl/pg_dump/pg_restore`). Für isolierte Tests: lokale Binaries unter `/usr/lib/postgresql/17/bin` (in dieser Umgebung vorhanden).
- Keine externen Dienste, keine produktiven Daten.

## Konfiguration (Beispiel, nur Platzhalter)
Datei `.env` lokal anlegen (nicht committen), Werte aus `.env.example` ableiten:
- `DATABASE_URL=postgresql://<user>@127.0.0.1:5432/<db>?schema=public` (lokal/intern)
- `MAAS_JWT_SECRET=<langer-zufälliger-lokaler-wert>`
- `MAAS_DEVICE_ENROLL_SECRET=<langer-zufälliger-lokaler-wert>`
- `MAAS_ALLOW_PUBLIC_REGISTRATION=false`
- `MAAS_CALL_RECORDING_DEFAULT=false`
- `MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION=false`
- `MAAS_CORS_ORIGIN=http://127.0.0.1:4173,http://127.0.0.1:4174` (exakte Origins, keine Wildcards)

## Startfolge (deterministisch)
1. **Konfiguration prüfen**: `.env` vorhanden, keine Platzhalter/Secrets im Frontend, CORS exakt.
2. **DB prüfen/erstellen** (Postgres läuft, leer oder dedizierte Test-DB): `createdb ...` bzw. bestehende lokale DB.
3. **Migrationen anwenden** (in Reihenfolge, idempotent pro frischer DB):
   - `0001_init` bis `0011_material_ledger` aus `packages/db/prisma/migrations/*/migration.sql`
   - Beispiel: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f packages/db/prisma/migrations/0001_init/migration.sql` (für jede Migration)
4. **Dependencies/Build**: `npm ci` (oder vorhandenes node_modules nutzen) → `npm run -w @maas/api build` / `npm run -w @maas/web build` / `npm run -w @maas/monteur build` (oder dev-Server für lokale Prüfung).
5. **API starten**: `PORT=3001 HOST=127.0.0.1 node --import tsx apps/api/src/index.ts` (oder gebautes Artefakt gemäß Projekt-Setup). Kein Start darf veraltete dist-Dateien unbeabsichtigt mischen; bei Build-Start `dist` frisch bauen.
6. **Web starten**: `VITE_API_URL=http://127.0.0.1:3001 npm run -w @maas/web dev -- --host 127.0.0.1 --port 4173`
7. **Monteur starten**: `VITE_API_URL=http://127.0.0.1:3001 npm run -w @maas/monteur dev -- --host 127.0.0.1 --port 4174`
8. **Healthcheck**: `curl -s http://127.0.0.1:3001/health/ready` erwartet `{"status":"ready"}`; Web/Monteur HTTP 200.

## Sicherheits-/Betriebsregeln
- Keine destruktiven Resets/Migrationen in Startskripte einbauen.
- DB nur intern erreichbar (localhost/interner Bereich), keine öffentliche DB.
- API nicht ungeprüft öffentlich exponieren; CORS nur exakte Origins.
- Secrets nie ins Frontend/Repo/Logs.
- Geräte/Benutzer/Passwörter nur über dokumentierte Admin-Prozedur, keine fest eingebauten Zugangsdaten.

## Offene Eingaben (Zielsystem) — NICHT erfunden
- Zielserver/Hostname, OS, Deploy-Pfad, Prozessmanager (systemd/docker/etc.).
- Interner Zugriffsweg (VPN/LAN/Reverse Proxy) und TLS-Terminierung.
- PostgreSQL-Produktivinstanz/Backup-Ziel (separat vom Test).
- Wer erhält Erstzugang/Admin-Rolle.
