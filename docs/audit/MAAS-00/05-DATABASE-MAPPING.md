# MAAS-00 / 05 — Database Mapping (A04)

**Zelle:** database-engineer (`ses_d7fb4049…`), Parent-Adjudikation der Zählung.

## Zähl-Korrektur (wichtig)

| Quelle | Rohzahl (Parent-Skript) | Korrigiert (Zelle, verifiziert) |
|---|---|---|
| CarryOS Prisma-Modelle | 152 `^model` inkl. **generated** Client-Schema (44) | **105 unique Quell-Modelle** (core-db 56 + apps/web 49, 3 Modell-Dubletten Docs-Delta); 152 nur inkl. generated |
| SHK Prisma-Modelle | 188 | 188 ✓ (ein Schema `apps/web/prisma/schema.prisma`, 4 Enums) |
| opengewerk Drizzle-Tables | 152 | 152 unique (153 Call-Sites, 1 Duplikat `suppliers`); 144 Prod-Schema + 9 Test/Fixture |
| haustechnik Drizzle-Tables | 98 | 98 ✓ |
| MAAS-Scaffold Prisma | 15 | 15 ✓ (1 Migration `0001_init`) |

## ORM / Migrationen / Tenancy / Audit

| Aspekt | CarryOS | SHK-Office | opengewerk | haustechnik | MAAS-Scaffold |
|---|---|---|---|---|---|
| ORM/DB | Prisma / PostgreSQL | Prisma / PostgreSQL | Drizzle / PostgreSQL (`dialect:'postgresql'`) | Drizzle / PostgreSQL | Prisma / PostgreSQL |
| Migrationen | core-db 13 + web 23 Dirs | 24 Einträge | 191 nummerierte SQL (immutable, ADR 0003) | 139 Dirs | 1 |
| Tenancy | `tenantId`-Spalten + `@@unique([tenantId,…])`; RLS in 20 SQL-Dateien (71× FORCE) | `tenantId` (711 Hits); `rls.sql` 182 ENABLE + 182 FORCE | `tenantColumn` (564 Hits) + RLS (77 ENABLE/101 FORCE), Rolle `opengewerk_app NOLOGIN`, instance-Tabellen bewusst tenant-frei | gleiche Plattform-RLS-Helfer (66 ENABLE) | keine Tenancy (single-tenant Ziel) |
| Idempotenz | `CoreIdempotencyRecord` ✓ | 1 `idempotencyKey` (+unique), Stripe-Fallback | **kein** Idempotenz-Key (Sync-Spalten stattdessen) — Lücke für MAAS | wie OG | fehlt — BUILD_NEW |
| Audit | `AuditLog`, ElectroWorkOrderAuditEvent | `AuditLog` | `audit_entries/chains/redactions/value_nonces` + `auditOperation`-Enum, Trigger-Sync-Spalten | dito + `audit.test.ts` | `AuditLog`-Modell vorhanden |

## Domänen-Abdeckung (Grep-verifiziert, Auszug)

| Domäne | CarryOS | SHK | opengewerk | haustechnik | MAAS-Scaffold |
|---|---|---|---|---|---|
| Kunde/Lead | CoreCustomer/Lead ✓ | ShkCustomer/Lead/Opportunity ✓ | customers/prospects ✓ | ✗ | Customer ✓ |
| Objekt/Standort | BusinessLocation ✓ | ShkStandort/Project ✓ | sites ✓ | properties/buildings/rooms ✓ | Property ✓ |
| Anlage | ✗ | ShkConnectedDevice/Twin ✓ | appliances/installations ✓ | **assets+Lifecycle+MeterReadings ✓** | Asset ✓ |
| Auftrag | ElectroWorkOrder ✓ | ShkProject/ServiceTicket ✓ | jobs ✓ | workOrders ✓ | WorkOrder ✓ |
| Angebot/Rechnung | CoreQuote/CoreInvoice ✓ | ShkQuote/ShkInvoice ✓ | documents + offers ✓ | ✗ | ✗ (BUILD_NEW) |
| Journal/Buchhaltung | CompanyLedger* ✓ | Kostenstelle/MwSt nur partiell | **journal*/cash-book ✓** | costSettings | ✗ |
| Lager/Fleet | ServiceCatalogItem (kein Lager) | **Material/StockMovement/Warehouse + ShkVehicle ✓** | stock (vehicle-Flag) | storeLabels | Material ✓ / Fleet ✗ |
| Wartung | ✗ | WartungsVertrag/MaintenanceContract ✓ | maintenance-contracts ✓ | **contracts/serviceReports/defects ✓** | ServiceCase ✓ |

## Ziel (genau ein führender Bestand je Domäne — Details 13)

CRM → SHK-Modellwelt als EXTRACT-Referenz · Beleg/ERP → OG-Dokumentenmodell als EXTRACT · Buchhaltung/Kanzlei → OG-Journal + api-spec-Kontrakt (API_CONNECT) · Lager/Fleet → SHK-Modelle als EXTRACT · Anlagen/Wartung → HT-Modelle als EXTRACT. MAAS-Scaffold (15 Modelle) ist auf diese Führung zu **konsolidieren**, nicht parallel zu erweitern (enthält bereits Customer+Asset+WorkOrder gemischt).
