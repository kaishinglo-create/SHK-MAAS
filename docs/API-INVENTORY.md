# API-INVENTORY – MAAS (Plan)

Stand: 2026-12-16 | Status: PLAN_ONLY

## Prinzipien
- Fastify + Zod Schemas, explizite Fehlercodes, Idempotency-Key für mutierende POSTs.
- RBAC + Geräteauth + Audit-Log Pflicht.
- Keine externen Side-Effects ohne Approval-Flag/Workflow-Step.

## Geplante Kern-Endpunkte
| Bereich | Methode | Pfad | Zweck | Status |
|---|---|---|---|---|
| Health | GET | /health/live | Liveness | NOT_STARTED |
| Health | GET | /health/ready | Readiness (DB/Queue/Model) | NOT_STARTED |
| Auth | POST | /auth/device/enroll | Gerät registrieren (Admin) | NOT_STARTED |
| Auth | POST | /auth/device/session | Gerätesession | NOT_STARTED |
| Auth | POST | /auth/user/login | Mitarbeiteranmeldung auf autorisiertem Gerät | NOT_STARTED |
| CRM | GET/POST | /customers | Kundenliste/anlage | NOT_STARTED |
| CRM | GET/POST | /customers/:id/properties | Objekte | NOT_STARTED |
| Assets | GET/POST | /properties/:id/assets | Anlagen | NOT_STARTED |
| Cases | GET/POST | /service-cases | Störungs-/Servicefälle | NOT_STARTED |
| Orders | GET/POST | /work-orders | Aufträge | NOT_STARTED |
| Dispatch | POST | /dispatch/suggestions | Dispositionsvorschlag | NOT_STARTED |
| Calendar | GET/POST | /appointments | Termine | NOT_STARTED |
| Quotes | GET/POST | /quotes | Angebote | NOT_STARTED |
| Invoices | GET/POST | /invoices | Rechnungsentwürfe | NOT_STARTED |
| Approvals | POST | /approvals/:id/approve | Freigabe (4-Augen je nach Typ) | NOT_STARTED |
| Materials | GET/POST | /materials | Artikel/Stammdaten | NOT_STARTED |
| Stock | POST | /stock/movements | Lagerbewegung (idempotent) | NOT_STARTED |
| Purchasing | POST | /purchase/requests | Bestellvorschlag | NOT_STARTED |
| Purchasing | POST | /purchase/orders/:id/approve | Bestellfreigabe | NOT_STARTED |
| Integrations | POST | /integrations/suppliers/:id/search | Großhändler-Suche (Adapter) | NOT_STARTED |
| Integrations | POST | /integrations/oems/:id/lookup | Hersteller-Lookup (Adapter) | NOT_STARTED |
| Knowledge | POST | /knowledge/import | Dokumentimport | NOT_STARTED |
| Knowledge | POST | /knowledge/search | Semantische Suche (mit Quellen) | NOT_STARTED |
| Voice | POST | /voice/events/call-started | Telefonie-Event | NOT_STARTED |
| Voice | POST | /voice/events/transcript | Transkript/Intent | NOT_STARTED |
| Mobile | POST | /mobile/sync | Offline-Sync Batch (idempotent) | NOT_STARTED |
| Audit | GET | /audit-log | Nachvollziehbarkeit | NOT_STARTED |

## Externe Adapter (nur Verträge/Fixtures in Phase 1)
- Großhandel: GC-Gruppe, Richter+Frenzel, REISSER, Pfeiffer & May (Adapter je realer Spezifikation).
- Hersteller: Vaillant, Viessmann, Bosch, Buderus, WOLF, Stiebel Eltron.
- Telefonie: SIP/Asterisk/Sipgate-Adapter (vorhandene Sipgate-Referenz nur nach Prüfung).
