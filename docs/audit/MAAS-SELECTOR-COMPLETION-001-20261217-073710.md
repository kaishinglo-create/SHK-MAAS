# MAAS SELECTOR COMPLETION 001 — Stammdatenauswahl im Servicefall-Formular (>100)

- **TASK-ID:** MAAS-SELECTOR-COMPLETION-001
- **Zeitpunkt:** 2026-12-17 07:37:10 CET
- **Branch/HEAD:** `feature/maas-03-automation-engine` @ `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e`
- **Grundlage:** `docs/audit/MAAS-OFFICE-USABILITY-002-CLOSURE-20261217-072852.md`

## Konkreter Bedienpfad (implementiert)

**Servicefall öffnen → Kunde auswählen → Seite 2 → Übernehmen → Objekt/Anlage wählen → speichern**

- In `/auftraege` (Servicefall-Formular) hat Kunde/Objekt/Anlage je einen **„Auswählen…“**-Dialog.
- Dialog: Suchfeld, Trefferliste, **Vorherige/Nächste**, explizite **„Übernehmen“**, Lade/Leer/Fehlerzustände.
- Objekt-Suche begrenzt auf gewählten Kunden (`customerId`), Anlagen-Suche auf gewähltes Objekt (`propertyId`).
- Parent-Wechsel setzt abhängige Auswahl zurück (Objekt/Anlage bzw. Anlage).
- Übernommene Auswahl zeigt **Beschriftung + ID-Ausschnitt** im Formular und bleibt bei Suche/Seitenwechsel sichtbar.
- Keine manuelle ID-Eingabe; kein Wechsel in andere Stammdatenseite als Voraussetzung.

## Technische Umsetzung

- `apps/web/src/components/MasterDataSelector.tsx` — wiederverwendbarer Auswahldialog (Suche/Pagination/Übernehmen).
- `apps/web/src/selectorLogic.ts` — browserunabhängige Request-/State-Koordination (Sequenzschutz).
- `apps/web/src/pages/OfficeFlow.tsx` — Integration in Servicefall-Formular; Payload nutzt ausgewählte IDs (`customerId/propertyId/assetId`).
- Veraltete Antworten: Request-Sequenz (`requestSeq`) wird nur angewendet, wenn sie zur aktuellen Anfrage passt; Parent-Wechsel invalidiert Zustand. ID-Auflösung setzt Label nur, wenn selektierte ID noch aktuell ist (Stale-Guard).

## Tests / Nachweise (getrennt bewertet)

| Art | Nachweis | Ergebnis |
|---|---|---|
| **Logiktests (browserunabhängig, dauerhaft im Projekt)** `apps/web/src/selectorLogic.test.ts` | ältere Antwort überschreibt neuere Seite/Suche nicht; Parent-Wechsel invalidiert pending/Items; stale Error überschreibt neues Ergebnis nicht; Schließen übernimmt nicht automatisch | PASS (4 Tests) |
| **Web-Testlauf** (`npm run -w @maas/web test`) | smoke + selectorLogic | PASS (5 Tests gesamt) |
| **Typecheck/Lint/Build** | `npm run -w @maas/web typecheck`, `npm run lint`, `npm run -w @maas/web build` | PASS |
| **API-Regression (Pagination)** | nicht erneut ausgeführt (keine API-Vertragsänderung in diesem Auftrag) | nicht ausgeführt |
| **Echte Browserprüfung/UI-E2E** | keine Browser-Runtime | **BLOCKED** (kein Browsernachweis) |

## Grenzen / Ehrliche Bewertung

- Die Bedienfunktion ist im Code implementiert; Browserklick-Nachweis fehlt (BLOCKED).
- Bei sehr großen Beständen ist die Auswahl über Suche/Pagination möglich; zusätzliches „Weitere laden“-Pattern wurde nicht umgesetzt (Vorherige/Nächste vorhanden).
- Keine produktive DB/keine externen Provider verwendet.
