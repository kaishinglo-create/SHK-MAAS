# MAAS-00 / 01 — Repository Inventory (A01)

**Datum:** 2026-12-16 · **Modus:** read-only, keine Ausführung der Quellcodes, keine Installs, keine Originale verändert.
**Delegation:** independent-review (A01–A03, `ses_d7fb5f88…`), database-engineer (A04/A05/A09), security-engineer (A06/A10/A13, parent-korrigiert), api-mcp-integration (A07/A08/A11/A12), verifier-gates (A14). Parent = Inventory-Skripte + Adjudikation.

## Quellen (7 + Scaffold)

| # | Quelle | Herkunft / Stand | SHA256 / HEAD | Dateien (exkl. node_modules/.git) | Reife |
|---|---|---|---|---|---|
| 1 | CarryOS-main.zip | `~/Downloads/CarryOS-main.zip` (12 MB, 1891 Einträge) | `37eaa06d…ca3e488` | 1364 | IMPLEMENTED (Plattform/Multi-Tenant) |
| 2 | SHK-Office-Edition-main.zip | `~/Downloads/SHK-Office-Edition-main.zip` (7.0 MB, 2177) — Duplikat `(1).zip` hash-identisch | `d8f50712…683da4` | 1368 | IMPLEMENTED (SaaS + SHK-Vertikal) |
| 3 | opengewerk | GitHub OpenGewerk/opengewerk (flacher Clone nach /tmp, read-only) | HEAD `b689780a…` (main) | 2496 | IMPLEMENTED (CRM/ERP, Elektro/PV-Kern) |
| 4 | opengewerk-haustechnik | GitHub (Clone /tmp) | HEAD `665cbf20…` | 1924 | IMPLEMENTED (Betreiber/Haustechik, pakete/) |
| 5 | opengewerk-api-spec | GitHub (Clone /tmp) | HEAD `d61af91e…` | 39 | SPEC/CONTRACT (OpenAPI+Schemas, keine Runtime) |
| 6 | opengewerk-website | GitHub (Clone /tmp) | HEAD `eff6968a…` | 100 | DOCS/MARKETING (Astro static) |
| 7 | opengewerk-kanzlei | GitHub (Clone /tmp) | HEAD `2316273b…` | 18 | DOCS-only (Konzept, kein Code) |
| 8 | maas-office-ai (Bestand) | `~/maas-office-ai`, **kein git**, Scaffold vom 2026-12-16 | — (81 Dateien, 15 Prisma-Modelle, 9 Unit-Tests) | 81 | SCAFFOLD/PLANNED |

## Vorarbeiten (Reconciliation, Phase 0)

- `~/MAAS-00-AUDIT.md` (15 KB, 2026-12-16) deckte CarryOS+SHK ab; seine Aussage „CarryOS.zip fehlt" ist **überholt** (ZIP jetzt vorhanden + Addendum im selben Dokument). Seine Root-Lizenzbehauptung (ISC an Wurzel) wurde von Zelle A01 korrigiert: ISC nur in `apps/web/package.json`, kein Root-LICENSE, SHK-Manifest `proprietary` → s. 02-LICENSE-MATRIX.md.
- `~/maas-office-ai/docs/*` + `registry/` (ARCHITECTURE, AGENT-REGISTRY, BLOCKERS u.a., 2026-12-16 19:37–20:11) existierten vor diesem Audit — **nicht überschrieben**; dieser Ordner `docs/audit/MAAS-00/` ist neu.
- UGC-OS-Haupt-Checkout (298 dirty) wurde nur als Schutzreferenz gelesen (Vorbefund: `SHK-Office-Edition/`-Kopie im UGC-Tree) — **keine UGC-Schreibzugriffe**, keine MAAS-Integration in UGC OS.

## Extraktions-/Clone-Methode

ZIPs per Python-`zipfile` nach `/tmp/opencode/maas-audit-src/` entpackt (kein Ausführen). GitHub-Repos flach (`--depth 1`) nach `/tmp/opencode/maas-sources/` geklont (Quellen vom Auftrag; keine Installs, kein Build). Rohinventar: `/tmp/opencode/maas-audit-src/inventory-raw.json`.

## Top-Level-Strukturen

- **CarryOS:** `apps/web` (Next 15), `apps/worker` (BullMQ), `packages/{core-db,agent-core,business-core,chat-core,plugin-sdk,…}`; Prisma (core-db + web), 44 SQL-Dateien.
- **SHK-Office:** wie CarryOS + `apps/agents` (Mastra), `apps/mobile` (Expo), `packages/plugins/shk`, `schemas/openapi/carryos-shk-v1.yaml` (31 Pfade).
- **opengewerk:** `packages/{domain,gewerke,platform,server,web}` — NestJS-Server, Drizzle/PostgreSQL, TanStack-Web (PWA).
- **haustechnik:** `packages/{catalogue,domain,server,web}` + `pakete/` (heizung, trinkwasser, elektro, brandschutz, raumluft, messstellen, arbeitsmittel, feiertage, landesrecht, allgemein).
- **api-spec:** `openapi/opengewerk-kanzlei-api.yaml` (11 Pfade), `schemas/*.json` (10), `conformance/`.
- **kanzlei:** nur `docs/konzept/Planungskonzept.md` + README — **kein Code**.
