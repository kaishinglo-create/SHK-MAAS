# MAAS OFFICE USABILITY 002 — Servicefall-Bearbeitung + Suche/Pagination

- **TASK-ID:** MAAS-OFFICE-USABILITY-002
- **Zeitpunkt:** 2026-12-17 06:56:47 CET
- **Branch/HEAD:** `feature/maas-03-automation-engine` @ `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e`
- **Grundlage:** `docs/audit/MAAS-MASTERDATA-UI-001-20261217-063558.md`
- **Schutz:** keine Installation/kein Commit/Push/Merge/Deploy; keine produktive DB/keine externen Provider/keine echten Kundendaten; nur SHK/MAAS.

## 1) Servicefall-Bearbeitung (Vertrag)

- **Endpoint:** `PATCH /service-cases/:id` (`cases:write`).
- **Explizite Allowlist:** nur `title`, `description`, `priority`, `source`, `status`, `expectedUpdatedAt`. Keine Relation-Felder (`customerId/propertyId/assetId`), keine Workflow-/Approval-/Auftrags-Felder.
- **Versionsschutz (atomar):** `expectedUpdatedAt` Pflicht (ISO). Server vergleicht mit aktuellem `updatedAt`; Update erfolgt per `updateMany` mit `id+updatedAt`-Bedingung. Konflikt => 409 `VERSION_CONFLICT` (kein stilles Überschreiben). UI behält Eingaben bei behebbaren Fehlern; bei Konflikt wird neu geladen und verständlich gemeldet.
- **Workflow-Snapshot-Vertrag:** Workflow-Start speichert Servicefall-Snapshot in Workflow-Input/Step-Outputs/Approval-Payload (z. B. Draft/Proposal). Die bearbeitbaren Felder werden vom Workflow danach nicht live rückwirkend gelesen; Bearbeitung ändert daher keine laufenden/abgeschlossenen Workflow-Snapshots. Relationsänderung ist über diesen Endpoint ohnehin gesperrt.
- **Audit:** `service_case.updated` mit `changedFields` (keine kompletten sensiblen Formularinhalte).

## 2) Suche / Pagination / Filter (API-kompatibel)

Erweitert (Antwort bleibt `{items,...}` kompatibel, ergänzt um `page,pageSize,total,totalPages`):

| Endpoint | Query | Serverseitig |
|---|---|---|
| `GET /customers` | `q,page,pageSize` | Suche (Name/Firma/E-Mail/Ort), Pagination, Sort `createdAt desc, id desc` |
| `GET /properties` | `q,customerId,page,pageSize` | Suche + Parent-Filter Kunde, Pagination, deterministische Sortierung |
| `GET /assets` | `q,propertyId,customerId,page,pageSize` | Suche + Parent-Filter Objekt/Kunde, Pagination, deterministische Sortierung |
| `GET /service-cases` | `q,customerId,propertyId,status,priority,page,pageSize` | Suche + fachliche Filter, Pagination, deterministische Sortierung |

- `pageSize` begrenzt (1..100). Ungültige Paging-Parameter => 400 (Zod).
- Gesamtzahl via `count()` separat (nicht aus einer Ergebnisseite abgeleitet).
- Dashboard-Aggregation bleibt eigener `count()`-Endpoint (`/dashboard/metrics`), unverändert korrekt.

## 3) UI

- **Servicefall-Detail:** Bearbeiten-Formular (Allowlist-Felder), Versionskonflikt verständlich, Eingaben bei behebbaren Fehlern erhalten, nach Erfolg/ Konflikt Backend-Reload.
- **Servicefall-Liste:** Suche, Seitenwechsel, Lade/Leer-Zustand; Refresh berücksichtigt aktuelle Suche/Seite.
- **Stammdaten:** Suchfelder + Pagination pro Liste (Kunden/Objekte/Anlagen), Parent-Filter clientseitig auf geladener Liste erhalten.
- **Auswahlfelder:** Servicefall-Formular lädt Stammdaten mit `pageSize=100` (pragmatische Verbesserung gegenüber nur erster Seite). Für sehr große Bestände >100 bleibt gezielte Suche in Stammdatenlisten nötig (Grenze dokumentiert).

## 4) Tatsächliche Prüfungen

| Prüfung | Ergebnis |
|---|---|
| `npm run -w @maas/api typecheck` | PASS |
| `npm run -w @maas/web typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run -w @maas/api build` | PASS |
| `npm run -w @maas/web build` | PASS (dist aktualisiert) |
| `apps/api/src/app.integration.test.ts` (Regression) | PASS |
| Gezielte API-Prüfung (isolierte Temp-PG, synthetische Daten): Pagination >1 Seite, Seiten 1/2/3 ohne Duplikate, leere Seite, ungültiger Paging-Param 400; Suche Kunde; Parent-Filter Property/Asset; erlaubte Servicefall-Änderung; stale Version => 409 ohne Überschreiben; unberechtigter Edit 403; Relations-Bypass-Feld abgelehnt 400; Dashboard-Zahl korrekt | PASS (14/14) |

**Browser-E2E:** BLOCKED (keine Browser-/Playwright-Runtime; keine erneute Suche/Installation).

## 5) Eigene Änderungen

- `apps/api/src/app.ts` — Pagination/Suche/Filter für Kunden/Objekte/Anlagen/Servicefälle; `PATCH /service-cases/:id` (Allowlist + Versionsschutz + Audit).
- `apps/web/src/pages/OfficeFlow.tsx` — Servicefall-Bearbeitung, Suche/Pagination.
- `apps/web/src/pages/MasterData.tsx` — Suche/Pagination-Steuerung.
- `docs/audit/MAAS-OFFICE-USABILITY-002-20261217-065647.md` — Bericht.

## 6) Verbleibende Grenzen

- Browser-E2E BLOCKED.
- Servicefall-Relationen (Kunde/Objekt/Anlage) nach Anlage nicht über PATCH änderbar (bewusst konservativ wegen Workflow-/Bezugskonsistenz).
- Auswahl-Dropdowns im Servicefall-Formular laden bis 100 Einträge; darüber hinaus Suche in Stammdatenansicht nutzen (kein async typeahead).
- „Gleiche Sortierwerte“-Tie-Breaker ist über `id desc` abgesichert; kein eigener Lasttest mit absichtlich identischen Timestamps.
- Keine Rechnungs-/Einkaufs-/Telefonie-/Offline-Erweiterung; keine Produktionsreife.
