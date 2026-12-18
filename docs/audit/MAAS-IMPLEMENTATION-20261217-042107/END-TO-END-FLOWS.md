# MAAS Implementation Audit — End-to-End Flows

Legende: **Beobachtung** = Code/Doku/Testergebnis direkt gesehen. **Schlussfolgerung** = aus Beobachtungen abgeleitet.

## 1) Kundenanfrage bis bezahlte Rechnung

| Schritt | UI | Route/Service | Validierung | Persistenz | Fehlerpfad | Testbeleg | Status |
|---|---|---|---|---|---|---|---|
| Kundenanfrage erfassen | Web "Telefon"/"Aufträge" Platzhalter (kein Formular) | `POST /voice/events/call-started`, `POST /voice/events/call-ended` (`app.ts`) | Zod `callEventSchema` / inline Zod | `CallRecord`, `CallSummary` | ZodError -> 400; auth/RBAC -> 401/403 | voice schema/fixture tests PASS neu; API call-event Integration nicht neu | PARTIAL |
| Servicefall anlegen | Platzhalter | `POST /service-cases` | `serviceCaseCreateSchema` | `ServiceCase` | 400/401/403 | app.integration früher PASS (nicht neu) | PARTIAL |
| Angebot erstellen | fehlt | fehlt | fehlt | kein Modell | n/a | keine | NOT_FOUND |
| Auftrag/Einsatz planen | Platzhalter | `POST /work-orders`, `POST /appointments`, `POST /workflows/service-case/:serviceCaseId/start` | Zod Schemas; Workflow-Checks | `WorkOrder`, `Appointment`, `Workflow*`, `ApprovalRequest`, `AuditLog` | u.a. `SERVICE_CASE_NOT_FOUND`, `VALIDATION_CUSTOMER_MISSING`, ILLEGAL_TRANSITION | engine.integration früher PASS; nicht neu | PARTIAL |
| Leistungsnachweis | fehlt | fehlt | fehlt | fehlt | n/a | keine | NOT_FOUND |
| Rechnung erstellen | fehlt | fehlt | fehlt | fehlt | n/a | keine | NOT_FOUND |
| Zahlung verbuchen | fehlt | fehlt | fehlt | fehlt | n/a | keine | NOT_FOUND |

**Beobachtung:** Der Code deckt nur den vorderen Teil (Call/ServiceCase/WorkOrder/Appointment/Approval) ab.  
**Schlussfolgerung:** End-to-End "Anfrage bis bezahlte Rechnung" ist **nicht geschlossen** (manuelle Brüche nach Servicefall/Termin).

## 2) Wartungstermin bis Monteurbericht und Folgeauftrag

| Schritt | UI | Route/Service | Validierung | Persistenz | Fehlerpfad | Testbeleg | Status |
|---|---|---|---|---|---|---|---|
| Wartungstermin planen | Platzhalter "Terminplanung/Disposition" | `POST /appointments` | `appointmentCreateSchema` | `Appointment` | 400/401/403 | nicht neu | PARTIAL |
| Termin beim Monteur anzeigen | Monteur statische Liste | keine API-Anbindung | keine | keine lokale Queue/DB im Monteur | keine echte Fehlerbehandlung | monteur smoke PASS (nur UI/Manifest) | MOCK_ONLY |
| Monteurbericht/Zeiten/Material/Fotos/Signatur | fehlt | fehlt | fehlt | kein Modell | n/a | keine | NOT_FOUND |
| Folgeauftrag erzeugen | fehlt | kein Endpoint/Workflow dafür | fehlt | fehlt | n/a | keine | NOT_FOUND |

**Schlussfolgerung:** Flow ist nicht implementiert; Monteur-App ist kein funktionsfähiger Feld-Client.

## 3) Materialbedarf bis Wareneingang und Auftragszuordnung

| Schritt | UI | Route/Service | Validierung | Persistenz | Fehlerpfad | Testbeleg | Status |
|---|---|---|---|---|---|---|---|
| Materialstamm pflegen | Platzhalter | `POST /materials`, `POST /suppliers` | Zod | `Material`, `Supplier` | 400/401/403 | nicht neu | PARTIAL |
| Bedarf erkennen | fehlt | fehlt | fehlt | fehlt | n/a | keine | NOT_FOUND |
| Bestellvorschlag/Bestellung | fehlt (Fixture-Adapter nur Suche) | `FixtureSupplierAdapter.searchProducts` nur Code | keine | keine Bestellungstabelle | n/a | integrations.test PASS (Fixture) | MOCK_ONLY |
| Wareneingang/Bestand/Reservierung | fehlt | fehlt | fehlt | kein Lager/Stock-Modell | n/a | keine | NOT_FOUND |
| Auftragszuordnung Materialkosten | fehlt | fehlt | fehlt | kein Buchungsmodell | n/a | keine | NOT_FOUND |

**Schlussfolgerung:** Keine Einkaufs-/Lager-Prozesskette; nur Stammdaten + Fixture.

## 4) Telefonanruf bis bestätigter Termin oder menschliche Übergabe

| Schritt | UI | Route/Service | Validierung | Persistenz | Fehlerpfad | Testbeleg | Status |
|---|---|---|---|---|---|---|---|
| Anruf eingeht (Telefonie) | fehlt | kein SIP/Provider-Webhook-Adapter im API-Code | n/a | n/a | n/a | keine | NOT_FOUND |
| Call-Event erfassen (Fixture/API) | Platzhalter "Telefon" | `POST /voice/events/call-started` | `callEventSchema` | `CallRecord` | 400/401/403 | voice tests PASS neu | PARTIAL |
| Zusammenfassung/Intent | Platzhalter | `POST /voice/events/call-ended` | inline Zod | `CallRecord` update + `CallSummary` | 400/401/403 | nicht neu | PARTIAL |
| Termin vorschlagen/bestätigen | kein UI-Flow | kein automatischer Übergang; Termin nur manuell/API separat | `appointmentCreateSchema` | `Appointment` | 400/401/403 | nicht neu | NOT_FOUND (automatisch) / PARTIAL (manuell API) |
| Menschliche Übergabe/Disposition | Platzhalter | kein dedizierter Übergabe-Endpoint/Queue | n/a | Audit/CallSummary.nextAction nur Text | n/a | keine | PARTIAL |

**Schlussfolgerung:** Kein echter Telefon-Flow; nur datenseitige Call-Notizen-Endpoints.

## 5) Offline-Monteurrückmeldung bis konsistenter Backend-Speicherung

| Schritt | UI | Route/Service | Validierung | Persistenz | Fehlerpfad | Testbeleg | Status |
|---|---|---|---|---|---|---|---|
| Offline erfassen | Hinweistext "geplant" | kein lokaler Sync-Store | keine | keine | keine | smoke PASS nur Manifest/Render | NOT_FOUND |
| Sync an Backend senden | fehlt | kein `/mobile/sync` o.ä. | keine | keine Sync-Tabellen | n/a | keine | NOT_FOUND |
| Konflikt/Dubletten behandeln | fehlt | keine Idempotenz/Conflict-Logik für Mobile-Sync | keine | keine | n/a | keine | NOT_FOUND |
| Konsistente Backend-Speicherung | Backend CRUD existiert online | Standard CRUD-Endpunkte | Zod/RBAC | Postgres via Prisma | 400/401/403 | API integration früher PASS (nicht neu) | PARTIAL (nur online) |

**Schlussfolgerung:** Offline-Ende-zu-Ende nicht vorhanden.

## Querschnittsbeobachtungen
- Vorhandene Schaltflächen/Navigation im Web beweisen keine Prozessintegration (meist statische `simple()`-Seiten).
- Einziger UI-Bereich mit echtem API-Versuch: Automation-Übersicht.
- Workflow-Motor kann ServiceCase->Approval->WorkOrder/Appointment persistieren, aber nur über API-Aufruf und mit manuellem Start/Approval; keine UI-geführte End-to-End-Bedienung.
