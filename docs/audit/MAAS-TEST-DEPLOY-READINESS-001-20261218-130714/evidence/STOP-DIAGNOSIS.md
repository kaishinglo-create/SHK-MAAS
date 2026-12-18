# STOP/Recovery Diagnose (belegt)

## Betroffener Lauf
- `/tmp/opencode/maas-e2e-run-2026-12-18T18-45-54-989Z-79651` (FAIL, 9 passed / 1 failed / 2 did not run)
- Test: `Büro: STOP/Recovery über echten UI-Flow (separater Nachweis)`
- Trace: `test-results/acceptance-MAAS-Browser-Ac-86b99-UI-Flow-separater-Nachweis--desktop-chromium/trace.zip`

## Befunde (Trace/Network/Console)
- Zustand vor dem Klick: Automation-Seite geladen, Kill-Switch-Karte zeigte **AUS** und Button **"Workflow-STOP aktivieren"** (frame-snapshot vor call@731).
- Tatsächlich erwarteter Button im fehlgeschlagenen Schritt: `Workflow-STOP aufheben` (else-Branch, Zeile 506). Dieser war nicht sichtbar, weil UI im AUS-Zustand war.
- POST `/system/kill-switch` wurde **nicht** gesendet (0-trace.network enthält keinen kill-switch Request).
- Kein Dialog-Event, kein PageError, keine relevante Console-Fehlermeldung.
- GET/Load des Kill-Switch-Zustands lieferte AUS (UI zeigt AUS).

## Ursache (belegt)
- Test prüfte `isVisible()` auf "Workflow-STOP aktivieren" ohne auf geladenen Kill-Switch-Zustand zu warten. Während "Lade Automation-Daten…" / vor Render war der Button nicht sichtbar => `isVisible()` false => else-Branch ("already active") => Erwartung "aufheben" schlug fehl. Kein Timing-"Sleep"-Problem im Produkt belegt; Test-Race/unknown-state-Logik.

## Fix (minimal)
- `e2e/acceptance.spec.ts`: auf geladenen Zustand warten (`expect(stopBtn.or(liftBtn)).toBeVisible()`), bei unerwartetem AUS-Zustand deterministisch auf AUS normalisieren, dann Dialog-Handler vor Klick registrieren, aktivieren, Erfolg+Aufheben-Button assertieren.
- Kein Sleep, keine Timeout-Erhöhung, keine gelockerte Assertion.

## "2 did not run"
- Ursache: `test.describe.serial(...)` in `e2e/acceptance.spec.ts`. Playwright serial überspringt verbleibende Tests nach Fehler.
- Fix: `test.describe(...)` (1 Worker bleibt in `playwright.config.ts` erzwungen). Cleanup im STOP-Test bleibt in `finally`.

## Nachweis nach Fix
- Isoliert STOP/Recovery: PASS (Run `/tmp/opencode/maas-e2e-run-2026-12-18T19-16-59-184Z-84868` nicht kopiert; Ergebnis PASS).
- Vollsuite frisch isoliert: **12 passed, Exit 0** (Run `/tmp/opencode/maas-e2e-run-2026-12-18T19-45-12-850Z-88463`, gespeichert unter `evidence/final-fullsuite-2026-12-18T19-45-12Z/`).
