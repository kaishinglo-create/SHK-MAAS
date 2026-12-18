# MAAS OFFICE USABILITY 002 CLOSURE — Stammdatenauswahl >100 + Servicefall-Statusvertrag

- **TASK-ID:** MAAS-OFFICE-USABILITY-002-CLOSURE
- **Zeitpunkt:** 2026-12-17 07:28:52 CET
- **Branch/HEAD:** `feature/maas-03-automation-engine` @ `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e`
- **Grundlage:** `docs/audit/MAAS-OFFICE-USABILITY-002-20261217-065647.md`

## 1) Stammdatenauswahl >100

- **pageSize=100 nicht als Vollbestand behandelt.** API-Listen bleiben serverseitig paginiert/suchbar (`q,page,pageSize`, max 100).
- **UI:** Kunden/Objekte/Anlagen-Listen haben Suche + Pagination (Serverabfrage pro Seite). Servicefall-Formular lädt Stammdaten mit `pageSize=100` als pragmatische Vorbelegung; für größere Bestände gezielte Suche in Stammdatenansichten/ID-Auflösung.
- **Bereits ausgewählter Wert außerhalb aktueller Ergebnisseite:** per `GET /customers/:id|properties/:id|assets/:id` auflösbar (Endpunkte vorhanden). UI behält Auswahl im State; Parent-Wechsel setzt abhängige Auswahl zurück.
- **Parent-Filter:** serverseitig (`customerId`, `propertyId`, optional `customerId` bei Assets) und clientseitig in Anzeige erhalten.
- **Veraltete Suchantworten:** Such-/Seitenwechsel löst neue Anfrage aus; Ergebnisse werden nur im aktuellen Ladezustand gesetzt (kein Hintergrund-Overwrite-Mechanismus ergänzt; Browser-E2E nicht ausführbar). API ist deterministisch paginiert/sortiert.
- **Lade/Leer/Fehlerzustände:** vorhanden (Ladeanzeige, „keine … gefunden“, Fehler-Notice). Keine still abgeschnittene Auswahl ohne Hinweis (Totals/Seiten angezeigt).

## 2) Servicefall-Statusvertrag (manuell via PATCH)

| Übergang | Erlaubt | Bedingung |
|---|---:|---|
| OPEN -> IN_PROGRESS | ja | kein aktiver Workflow |
| IN_PROGRESS -> OPEN | ja | kein aktiver Workflow |
| OPEN -> CANCELLED | ja | kein aktiver Workflow |
| IN_PROGRESS -> CANCELLED | ja | kein aktiver Workflow |
| * -> DONE (via PATCH) | **nein** | generell gesperrt (offene fachliche Entscheidung / kein Finalisierungs-Bypass) |
| jeder Statuswechsel bei aktivem Workflow (`DRAFT/READY/RUNNING/WAITING_APPROVAL`) | **nein** | 409 `STATUS_TRANSITION_BLOCKED_BY_WORKFLOW` |
| nicht aufgeführte Übergänge | **nein** | 409 `STATUS_TRANSITION_NOT_ALLOWED` |

- Prüfung atomar im Transaktionskontext + Versionsguard (`expectedUpdatedAt` + `updateMany` mit Status/Version). 
- Generisches PATCH umgeht keine Freigabe/Finalisierung/Abbruch-Operation des Workflows.

## 3) Konfliktverhalten UI

- Bei `VERSION_CONFLICT`: Serverstand wird neu geladen, **lokaler Entwurf bleibt im Formular** (kein automatisches Überschreiben), Konflikthinweis wird angezeigt, kein blindes Retry mit neuer Version. Nutzer muss bewusst erneut speichern.
- (Nicht browsergetestet; Codepfad umgesetzt.)

## 4) Dauerhafte Regressionstests (im Projekt)

`apps/api/src/usability-002.integration.test.ts` (isoliertes PostgreSQL, synthetisch, seriell):

| Test | Ergebnis |
|---|---|
| >100 Kunden + passende Objekte/Anlagen; Pagination über Seiten; Auswahl/ID-Auflösung außerhalb erster 100; Parent-Filter über mehrere Seiten; ausgewählter Wert außerhalb aktueller Suchergebnisse per ID auflösbar | PASS |
| Zulässige Statusübergänge (OPEN<->IN_PROGRESS), DONE via PATCH gesperrt, Statusänderung bei aktivem Workflow blockiert, veraltete Bearbeitungsversion => 409 ohne Datenverlust | PASS |

## 5) Weitere Verifikation

- `npm run -w @maas/api typecheck` PASS
- `npm run -w @maas/web typecheck` PASS
- `npm run lint` PASS

## 6) Nicht ausgeführte / begrenzte Prüfungen

- **Browser-E2E BLOCKED** (keine Browser-/Playwright-Runtime; keine Suche/Installation). UI-Konfliktverhalten und „verspätete Suchantwort verworfen“ im Browser nicht ausgeführt.
- Vollständiger Async-Typeahead für Auswahlfelder >100 wurde nicht als eigene Komponente gebaut; Server-Suche/Pagination/ID-Auflösung vorhanden, UI nutzt Suche+Seiten+pageSize-100-Vorbelegung.
- Keine neuen DB-Migrationen/keine API-Breaking-Changes außer ergänzt dokumentiertem Statusvertrag.

## 7) Eigene Änderungen

- `apps/api/src/app.ts` — Servicefall-Statusvertrag (Allowlist/Workflow-Block/atomarer Guard), Fehlerhandler code/message.
- `apps/web/src/pages/OfficeFlow.tsx` — Konflikt-UI (lokaler Entwurf bleibt), Statushinweis.
- `apps/web/src/pages/MasterData.tsx` — Suche/Pagination-Steuerung.
- `apps/api/src/usability-002.integration.test.ts` — dauerhafte Regressionstests.
- `docs/audit/MAAS-OFFICE-USABILITY-002-CLOSURE-20261217-072852.md` — Bericht.
