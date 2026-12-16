# MAAS-00 / 06 — API Inventory (A08, Auszug)

Zählmethode: Next-`route.ts` unter `/api/` (CarryOS/SHK) bzw. NestJS-Controller/OpenAPI (opengewerk-Familie). Rohdaten: `inventory-raw.json` + Zellen A08/A11.

| Quelle | API-Fläche (nachgewiesen) | Externe Integrationen | Status |
|---|---|---|---|
| CarryOS | 155 `route.ts` (apps/web) + Worker-Prozessoren; Connector-Framework (Registry/Catalog/OAuth/Marketplace) | Twilio/sipgate nur Katalog-Einträge (Connector-Catalog), S3, Redis/BullMQ | IMPLEMENTED (Plattform, kein SHK-Vertikal-API) |
| SHK-Office | **350** `route.ts`; SHK-Domänen: `angebote, anrufe, auftraege, rechnungen, kunden, einkauf, lager, hersteller, grosshandel, mobile/*, datev/export, voice/webhook` u. v. m.; `schemas/openapi/carryos-shk-v1.yaml` = 31 Pfade | VAPI/Bland-Style-Voice-Webhook (Secret-Header), Twilio-Erwähnungen, DATEV-Export; **kein** echter Supplier-API-Client gefunden (Hersteller = Feld, Großhandel = UI/Route ohne Provider-Protokoll) | IMPLEMENTED (UI/Routen), Supplier = PARTIAL/MOCK |
| opengewerk | NestJS-Controller je Domäne (u. a. `documents/{zugferd,cii}.ts`, `api/e-invoice.controller.ts`, assets/maintenance); keine Next-Routen | DATEV-Konvention (SKR03/SKR04-JSON, Tax-Codes), XRechnung/ZUGFeRD-Regeln (`domain/rules/e-invoice.ts`) | IMPLEMENTED (Kontrakte/Regeln), Kanzlei^* s. u. |
| opengewerk-haustechnik | `assets.controller.ts` u. a. | Catalogue-Package (Hersteller-/Materialkataloge als Datenpakete, keine Live-API) | PARTIAL→ADAPT-kandidat |
| opengewerk-api-spec | **OpenAPI 11 Pfade**: `/periods /journal /accounts /balances /open-items /documents/{id} /inquiries /proposals /coa-profile /audit-export /access-log`; 10 JSON-Schemas (journal-entry, account, balance, open-item, period, document, booking-proposal, chart-of-accounts-profile, inquiry, access-log-entry); Conformance-Tests (static/fixture/live) | Kanzlei-/DATEV-Hub-Schnittstelle, Webhook-Doku, Scopes-Doku | SPEC IMPLEMENTED (Apache-2.0) — **einzige direkt übernehmbare API-Spezifikation** |
| opengewerk-kanzlei | keine API (Konzept-Docs) | — | PLANNED |
| MAAS-Scaffold | Fastifygerüst `apps/api`, `packages/integrations` = FixtureSupplier/FixtureManufacturer-Adapter | keine Live-Clients | MOCK_ONLY |

^ Kanzlei-Impl. existiert in keinem Repo als lauffähiger Server; die Spec ist der Kontrakt, eine MAAS-seitige Implementierung (eigenständig oder als Adapter auf OG-Journal) ist BUILD_NEW.

## MAAS-Entscheid (API)

1. **Kanzlei/Buchhaltung:** api-spec (Apache-2.0) als führenden Kontrakt übernehmen (API_CONNECT), serverseitig gegen OG-Journal-Modell (EXTRACT) oder eigenen Ledger implementieren.
2. **Supplier/Manufacturer:** keine Quelle hat echte Provider-Protokolle → MAAS-Adaptervertrag + Fixtures + Sandbox-Tests definieren; echte Zugänge = EXTERNAL_BLOCKED (Zugangsdaten/Specs fehlen, keine Live-Aufrufe in diesem Audit).
3. **DATEV/XRechnung/ZUGFeRD:** Formate aus OG/SHK als Referenz adaptieren; fachliche/steuerliche Abnahme + Empfänger-Praxistest sind P0-Gates vor Produktivnutzung (OG-README bestätigt offenen E-Rechnung-Praxistest).
