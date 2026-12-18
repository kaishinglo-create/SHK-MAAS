# MAAS Browser Acceptance — Nachweis

## Finaler Lauf (grün)
- Run: `/tmp/opencode/maas-e2e-run-2026-12-18T19-45-12-850Z-88463`
- Command: `MAAS_E2E_PG_PORT=55433 MAAS_E2E_API_PORT=13101 MAAS_E2E_WEB_PORT=14173 MAAS_E2E_MONTEUR_PORT=14175 node --import tsx scripts/browser-acceptance.mjs`
- Ergebnis: **12 PASSED / 0 FAILED / 0 SKIPPED** (12), Exit 0.
- Umgebung: frischer temp Postgres 55433, Migrationen 0001–0011, Seed, API 13101 / Web 14173 / Monteur 14175, CORS exakt auf diese Origins, 1 Worker, Preflight (API ready + Web-Marker `MAAS Office AI` + Monteur-Marker `MAAS Monteur`) OK.
- Evidence: `evidence/final-fullsuite-2026-12-18T19-45-12Z/` (run.log, playwright.log, result.json).

## Diagnostizierter Zwischenfall (separat)
- Run: `/tmp/opencode/maas-e2e-run-2026-12-18T18-45-54-989Z-79651` — 9 PASSED / 1 FAILED / 2 DID NOT RUN, Exit 1.
- FAIL: STOP/Recovery. Ursache (belegt, Trace): UI zeigte AUS + "Workflow-STOP aktivieren", kein POST `/system/kill-switch`, kein Dialog, keine Console/PageError; Test prüfte `isVisible()` vor geladenem Zustand und nahm falschen else-Branch. Fix: auf geladenen Zustand warten (`or()`), deterministischer AUS-Ausgangszustand, Dialog-Handler vor Klick. Keine Sleeps/Timeout-Aufweichung.
- 2 did not run: `test.describe.serial` übersprang Rest nach Fehler. Fix: `test.describe` (1 Worker bleibt).
- Diagnose: `evidence/STOP-DIAGNOSIS.md`.

## Historisch (separat)
- 11 PASSED / 1 FAILED / 0 SKIPPED vor Kettenfix (FAIL nur Kette: Heading-Selektor + paginierte Case-Auswahl). Nicht mit finalem Lauf zusammenrechnen.

## Fixes (evidenzbasiert)
- Kette: Heading "Servicefälle & Workflow", Case-Auswahl per Suche, Monteur-Heading statt `.card`, Quote/Invoice/Payment Kundenauswahl auf Formular-Card gescoped.
- STOP/Recovery: geladener Zustand + deterministischer Startzustand + Dialog vor Klick; Cleanup in `finally`.
- Harness: konfigurierbare Ports, Port-Konflikt-Abbruch, strictPort, Marker-Preflight, eigene Prozessgruppen-Cleanup, Run-Ordner/Logs/Result, Interrupt-Status, Testfilter, Lock.

## Grenzen
- Browser-Acceptance für den getesteten Codezustand grün belegt; keine Produktionsreife-Aussage.
- Keine Sleeps; keine abgeschwächten Assertions; keine API/DB-Ersatzhandlungen für UI-Übergänge.
