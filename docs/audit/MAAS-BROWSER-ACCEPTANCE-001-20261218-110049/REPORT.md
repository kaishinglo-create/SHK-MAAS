# MAAS-BROWSER-ACCEPTANCE-001 (2026-12-18 11:00:49 UTC)

## Getesteter Arbeitsstand
- Repo: `/home/kaishinglo/maas-office-ai`
- Branch: `feature/maas-03-automation-engine`
- HEAD: `fc27e65 test(maas): harden workflow/job engines and add acceptance evidence`
- Arbeitsbaum: umfangreiche bestehende uncommitted Änderungen vorhanden (nicht von diesem Lauf); zusätzlich gezielte Änderungen dieses Laufs (siehe unten). Keine Commits/Pushes/Merges/Deployments.

## Installierte Versionen / Installationsumfang (nur Browser-Testumgebung)
- Node: `v22.23.5`, npm: `10.9.9`
- Installiert (gezielt, keine pauschalen Upgrades): `@playwright/test@1.52.0` (devDependency, exact) via `npm install -D --no-audit --no-fund --save-exact @playwright/test@1.52.0`
- Browser-Binaries (Playwright): Chromium 136.0.7103.25 (playwright build v1169), Chromium Headless Shell 136.0.7103.25, FFMPEG build v1011 heruntergeladen nach `/home/kaishinglo/.cache/ms-playwright/` (kein `--with-deps` / kein apt).
- Lockfile/Manifest geändert: `package.json`, `package-lock.json` (durch Playwright-Installation).
- Systempaket-Installation: keine.

## Isolierte Testumgebung
- Temporäres PostgreSQL 17 (lokal, Unix-Socket unter Tempdir), DB `maas_e2e`, Migrationen 0001–0011 angewendet.
- Ausschließlich synthetische Nutzer/Geräte/Geschäftsdaten (Fixture-Seed über `e2e/seed.mjs`, ausdrücklich als Fixture-Vorbereitung markiert). Keine bestehende `.env`/produktive DB verwendet.
- API lokal auf `127.0.0.1:3101`, Büro-Web auf `127.0.0.1:4173`, Monteur-App auf `127.0.0.1:4174` (VITE_API_URL auf lokale Test-API).
- Browsertests seriell (`workers: 1`), Chromium Desktop-Viewport; Monteur-Flow im Test mit schmalem Viewport vorgesehen.
- Testzugangsdaten nicht in Report/Screenshots protokolliert.

## Reproduzierbarer lokaler Testbefehl
Voraussetzung: lokale Abhängigkeiten vorhanden, Postgres-Binaries unter `/usr/lib/postgresql/17/bin`.

```bash
node scripts/browser-acceptance.mjs
```

(Orchestriert: Temp-Postgres + Migrationen + Fixture-Seed + lokale API/Web/Monteur + Playwright `--config=playwright.config.ts --workers=1`, danach Cleanup eigener Prozesse/Temp-Ressourcen.)

## Echte Browser-Testmatrix

| Ablauf | Status | Konkretes Ergebnis / Nachweis |
|---|---|---|
| Büro Login | PASS | Playwright `Büro: Login/Logout + abgelaufene Sitzung` PASS: Anmeldung über Login-Formular (UI), Benutzername sichtbar. |
| Büro Logout | PASS | Derselbe Test: Abmelden-Button klickbar, Login-Ansicht erscheint. |
| Abgelaufene Sitzung | PASS | Derselbe Test: ungültiges/abgelaufenes Token gesetzt, geschützte Route aufgerufen, Auth-Provider verwirft Session nach /me-401 und zeigt Anmeldung erforderlich/Anmeldung. |
| Kunde anlegen (UI) | PASS | `Büro: Kunde/Objekt/Anlage anlegen + Auswahl außerhalb erste 100` PASS: Kunde per Formular angelegt, Erfolgsmeldung sichtbar. |
| Objekt anlegen (UI) | PASS | Derselbe Test: Objekt per Formular angelegt, Erfolgsmeldung sichtbar. |
| Anlage anlegen (UI) | PASS | Derselbe Test: Anlage per Formular angelegt, Erfolgsmeldung sichtbar. |
| Auswahl Stammdatensatz außerhalb erste 100 | PASS | Derselbe Test: Fixture-Kunde #101 (synthetisch) per Suche gefunden/ausgewählt (nicht nur erste 20/100 sichtbar). |
| Servicefall anlegen/bearbeiten + Versionskonflikt | BLOCKED (nicht browser-bestanden) | Umfassender End-to-End-Test (`Büro+Monteur: kompletter Kernablauf im Browser`) vor Abschluss fehlgeschlagen wegen Test-Selektor/Flow-Mismatch auf OfficeFlow-Seite (nicht als Produktfehler bestätigt). Kein bestandener Browsernachweis. |
| Angebot erstellen/freigeben/Entscheidung dokumentieren/kontrolliert in Auftrag übernehmen | BLOCKED | Nicht im Browser bis zum Ende nachgewiesen (abhängig vom obigen E2E-Testlauf). |
| Auftrag einem Monteur zuweisen | BLOCKED | Nicht im Browser bis zum Ende nachgewiesen. |
| Monteur eigener Auftrag / fremder unzugänglich / Start / Materialverbrauch+Teilrückgabe / Bericht speichern+übergeben | BLOCKED | Nicht im Browser bis zum Ende nachgewiesen. API/Code-Nachweise vorhanden (frühere Integrationstests + Code), aber keine vollständige Browserbedienung. |
| Büro Korrektur anfordern / Monteur neue Fassung / Büro prüft / alte Fassung bleibt | BLOCKED | Nicht im Browser bis zum Ende nachgewiesen. |
| Rechnungsentwurf mit Herkunft anlegen/intern freigeben + Ausgabesperre | BLOCKED | Nicht im Browser bis zum Ende nachgewiesen. |
| Zahlungseingang erfassen/stornieren + keine Zuordnung zum Entwurf | BLOCKED | Nicht im Browser bis zum Ende nachgewiesen. |
| Workflow-Freigabe/Reject, Workflow-Stopp und Recovery | BLOCKED | Nicht als persistenter Browserablauf ausgeführt (nur Seiten vorhanden). |
| Materialreservierung, Bestellentwurf, Teilwareneingang (UI) | BLOCKED | Nicht als persistenter Browserablauf ausgeführt. |
| Lade-/Leer-/Fehlerzustände + wiederholte Bedienaktionen | PARTIAL | Fehlerzustand bei initialem CORS-Blocker real beobachtet und behoben; systematische Browserabdeckung nicht abgeschlossen. |
| Tastaturbedienung wesentlicher Aktionen | PARTIAL | Login im Monteur-Test per Enter ausgelöst; vollständige Tastaturabnahme nicht abgeschlossen. |
| Büro Desktop + Monteur schmaler Viewport | PARTIAL | Desktop-Viewport in Playwright-Projekt; schmaler Viewport im umfassenden Test vorgesehen, aber Test nicht bis Monteur-Teil bestanden. |

## Behobene Fehler / geänderte Dateien

### Behobener Browser-Blocker (real gefunden)
- **CORS blockierte Browser-UI gegen lokale API** (`origin: false` in API). Symptom im echten Browserlauf: "Failed to fetch" im Login.
- Fix (minimal): `apps/api/src/app.ts` erlaubt lokale Origins (`http://127.0.0.1:*`, `http://localhost:*`) bzw. explizit per `MAAS_CORS_ORIGIN` (CSV). Keine Lockerung von Auth/Rechten/STOP/Ausgabesperre/Validierung.

### Test-/Harness-Dateien dieses Laufs
- `playwright.config.ts` (neu, seriell, 1 Worker)
- `e2e/seed.mjs` (neu, synthetische Fixture-Vorbereitung)
- `e2e/acceptance.spec.ts` (neu, persistente Browser-Testfälle; 2 PASS, 1 FAIL/unvollständig)
- `scripts/browser-acceptance.mjs` (neu, reproduzierbarer lokaler Orchestrator)

### Bereits aus vorherigem Restlücken-Lauf (uncommitted, nicht Git-gesichert)
- `apps/monteur/src/App.tsx`, `apps/api/src/app.ts` (Material/Idempotenz/Rückgabe-Lock), neue/angepasste API-Integrationstests, Doku-Updates (siehe Master-Update).

## Screenshots / Artefakte
- `screenshots/officeflow-comprehensive-test-failed.png` (Fehlschritt des umfassenden Browserablaufs).
- Playwright-Artefakte lokal unter `test-results/` / `playwright-report/` (nicht aufgeräumt über Nutzdaten hinaus). Keine Tokens/Headers/Zugangsdaten in Report aufgenommen.

## Offene Grenzen / Blocker
- **Browserabnahme NICHT abgeschlossen**: nur 2 von 3 persistente Browsertests PASS; der umfassende Kernablauf ist nicht vollständig browser-bestanden. Fehlende echte Browsernachweise für Servicefall/Versionskonflikt, Quote->Transfer, Zuweisung, Monteur-Verbrauch/Rückgabe/Bericht, Büro-Korrektur/Prüfung, Rechnungsentwurf/Freigabe/Ausgabesperre, Zahlung/Storno/keine Zuordnung, Workflow-Stop/Recovery, Reservierung/PO/Teilwareneingang.
- **Ursache des Fehlschlags**: Testskript-Selektor/Flow-Annahme gegen tatsächliche OfficeFlow-UI (nicht als Produktdefekt belegt). Erfordert gezielte Testanpassung und erneute Ausführung.
- **Forderungsmodell/Zahlungszuordnung**: fachlich separat BLOCKED (unverändert).
- **Git-Sicherung**: nicht erfolgt (Änderungen weiter uncommitted/un-gepusht).
- **Kein Produktionsreife-Nachweis**.

## Ausgeführte Prüfungen (dieser Lauf)
- `npx playwright --version` => 1.52.0
- Chromium-Launch Smoke: PASS (`node -e ... chromium.launch()/page.goto/data:text`)
- `npx playwright test --config=playwright.config.ts --reporter=list -g "Login/Logout"` => 1 PASS
- `npx playwright test --config=playwright.config.ts --reporter=list -g "Kunde/Objekt/Anlage"` => 1 PASS
- `npx playwright test --config=playwright.config.ts --reporter=list -g "kompletter Kernablauf"` => 1 FAIL (Selektor/Flow-Mismatch, siehe Screenshot/Trace)

## Bereinigung
- Eigene Test-DB-/API-/Vite-Prozesse und Temp-DB-Verzeichnis des manuellen Laufs beendet/entfernt. Keine fremden Prozesse bereinigt.

## Nachtrag (Fortsetzung)
- CORS gehärtet gemäß Vorgabe: Wildcard-localhost-Ports entfernt. `MAAS_CORS_ORIGIN` akzeptiert nur explizite Origin-Liste (vollständiger Stringvergleich durch `@fastify/cors`), Default `false` (kein Cross-Origin). Kein `null`, keine Fremd-Origin, keine Teilstring-/Suffixprüfung.
- Harness aktualisiert: `scripts/browser-acceptance.mjs` setzt `MAAS_CORS_ORIGIN` exakt auf die verwendeten Web-/Monteur-Origins.
- Positive/negative Tests ergänzt: `apps/api/src/cors-origin.unit.test.ts` PASS (6 Tests: exakte erlaubte Origin, fremde Origin abgelehnt, anderer localhost-Port abgelehnt, `null` abgelehnt, Default ohne Env abgelehnt).
- Re-Run nach CORS-Härtung auf isolierter Temp-DB: Browser-Tests `Login/Logout + abgelaufene Sitzung` PASS, `Kunde/Objekt/Anlage anlegen + Auswahl außerhalb erste 100` PASS (2/2).
- Umfassender End-to-End-Test bleibt FAIL/unvollständig (Selektor/Flow-Mismatch gegen reale OfficeFlow-UI) und wurde in diesem Lauf nicht bis zum vollständigen PASS geführt. Browserabnahme bleibt offen.

## Nachtrag 2 (Ausführungsversuch fortgesetzt)
- Umfassender Test erneut ausgeführt (frische isolierte Temp-DB, explizite CORS-Origins).
- Fortschritt: Login + Stammdaten-Auswahl + Servicefallanlage im Browser tatsächlich ausgeführt; Servicefall wurde angelegt (`Servicefall angelegt (...)`, Eintrag/Detail sichtbar).
- Erster neuer FAIL danach: Playwright strict-mode ambiguity (`Browser-E2E Wartung` in Zelle + Detail-Strong) = **Test-Selektorproblem**, kein bestätigter Produktfehler. Selektor im Test korrigiert (`getByRole('cell', ...)`), aber vollständiger Re-Run des Gesamtablaufs danach nicht abgeschlossen.
- Die übrigen geforderten Teilabläufe (Quote->Transfer->Zuweisung, Monteur, Korrektur/Prüfung, Rechnung/Ausgabesperre, Zahlung/Storno/keine Zuordnung, Workflow Stop/Recovery, Reservierung/PO/Teilwareneingang, eigenständige Test-Entkopplung) wurden in diesem Turn nicht bis PASS ausgeführt.

### Aktueller Status je gefordertem Bereich (ehrlich)
- CORS: PASS (gehärtet + 6/6 Tests).
- Login/Logout/abgelaufene Sitzung: PASS (Browser).
- Kunde/Objekt/Anlage + Auswahl außerhalb erste 100: PASS (Browser).
- Servicefallanlage (UI): PASS beobachtet im Lauf (Fall angelegt sichtbar), aber nicht als eigener entkoppelter grüner Test finalisiert.
- Servicefallbearbeitung/Versionskonflikt: NOT_RUN (nach Selektorkorrektur nicht erneut grün abgeschlossen).
- Angebot/Entscheidung/Auftragsübernahme/Zuweisung: NOT_RUN.
- Monteurarbeit/Material/Bericht: NOT_RUN.
- Berichtskorrektur/Büroprüfung: NOT_RUN.
- Rechnungsentwurf/Ausgabesperre: NOT_RUN.
- Zahlung/Storno/gesperrte Zuordnung: NOT_RUN.
- Workflow-Freigabe/Reject/STOP/Recovery: NOT_RUN.
- Reservierung/Bestellentwurf/Teilwareneingang: NOT_RUN.
- Zusammenhängender Kernablauf: FAIL (Test-Selektorproblem bei Fall-Detail; danach nicht abgeschlossen).

**Nächste konkrete Aktion:** umfassenden Test nach Selektorkorrektur erneut ab erstem Fehler laufen lassen; dann in unabhängige Tests aufteilen (eigene Fixtures je Test) und seriell bis grün/FAIL-Nachweis ausführen.
