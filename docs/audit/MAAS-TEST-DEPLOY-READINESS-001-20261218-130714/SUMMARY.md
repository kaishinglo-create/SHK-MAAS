# MAAS Test/Deploy Readiness — Summary

Stand: 2026-12-18 (konsolidiert, finaler Browserlauf)

## Ergebnis (aktueller Stand)

- **Vollsuite (frische isolierte DB, 1 Worker, hardened Harness): 12 PASSED / 0 FAILED / 0 SKIPPED. Exit 0.**
  - Run: `/tmp/opencode/maas-e2e-run-2026-12-18T19-45-12-850Z-88463`
  - Evidence: `docs/audit/MAAS-TEST-DEPLOY-READINESS-001-20261218-130714/evidence/final-fullsuite-2026-12-18T19-45-12Z/` (`run.log`, `playwright.log`, `result.json`)
  - Config: temp Postgres 55433, API 13101, Web 14173, Monteur 14175, CORS exakt auf diese Origins, Migrationen 0001–0011, Seed, Preflight (API ready + Web-Marker + Monteur-Marker) OK.
- **Fachlicher Restore (separat): PASS** (repräsentativer Dump/Restore-Vergleich, SRC=TGT). Siehe `OPERATIONS-AND-RESTORE.md`.

## Historische (separat, nicht zusammenrechnen)
- Vor Kettenfix/Harness-Härtung: 11 PASSED / 1 FAILED / 0 SKIPPED (Kette FAIL; Heading/Pagination-Ursachen belegt).
- Zwischenstand (STOP-Diagnose-Lauf): 9 PASSED / 1 FAILED / 2 DID NOT RUN (STOP FAIL wegen Test-Race/unknown-state-Logik; 2 not-run wegen `describe.serial`). Evidence: `evidence/stop-failure-2026-12-18T18-45-54Z/`, Diagnose: `evidence/STOP-DIAGNOSIS.md`.

## Was gefixt wurde (evidenzbasiert)
- **STOP/Recovery (Testfehler):** Trace zeigte AUS-Button sichtbar, kein POST `/system/kill-switch`, kein Dialog, kein Console/PageError; Test ging wegen `isVisible()` vor geladenem Zustand in falschen else-Branch. Fix: auf geladenen Kill-Switch-Zustand warten (`or()`), kein Toggle aus unbekanntem Zustand, Dialog-Handler vor Klick, Erfolg/Lift-Button assertieren. Kein Sleep/Timeout/gelockerte Assertion.
- **2 not-run:** Ursache `test.describe.serial`. Fix: `test.describe` (1 Worker bleibt konfiguriert).
- **Kette (vorherige Fixes, belegt):** Heading-Selektor, paginierte Case-Auswahl per Suche, Monteur "Meine Aufträge" Role-Heading, Zahlungs-/Quote-/Invoice-Kundenauswahl auf Formular-Card gescoped.
- **Harness:** Ports konfigurierbar, belegte Ports abgelehnt, Vite `--strictPort`, PIDs/Ports/Run-Config, `E2E_BASE_*`/CORS aus Laufkonfig, Marker-Preflight, eigene Prozessgruppen-Cleanup, Run-Ordner mit Logs/Exit/Result, Interrupt-Status, Testfilter-Passthrough, Lock.

## Keine Behauptungen
- Keine Produktionsreife. Kein Git-Backup/Push/Commit/Merge. Kein Deploy/keine produktive DB/keine externen Produktivaktionen.

## Blocker / offen
- Forderungszuordnung fachlich BLOCKED.
- Git-Remote lokal/unverifiziert (`/tmp/opencode/shk-maas-remote`) — kein Push.
- Externe Inputs fehlen (Server, GitHub, Telefonie, Großhändler/Hersteller, Firmen-/Steuerdaten) — sicher lokal bereitstellen.
- Migrationsstand-Nachweis: SQL-Migrationen 0001–0011 frisch eingespielt + Schema-Tabellen identisch belegt; Prisma-Migrationstabellenverlauf nicht nachgewiesen (kein `_prisma_migrations` in diesem Setup).
