# MAAS-00 — SYNTHESIS (Seven-Codebase MECE Integration Audit)

**Datum:** 2026-12-16 · **Modus:** vollständig read-only · **Status: STOP vor produktiver Integration — Owner-Freigabe erforderlich.** Keine Originalprojekte verändert, keine Deployments/Live-APIs/Paid-Aktionen/Installs, keine Secrets ausgegeben. Outputs ausschließlich hier (`maas-office-ai/docs/audit/MAAS-00/`).

## Quellenbasis (7 Codebases + Bestand)

CarryOS (ZIP, 1364 Dateien, 105 unique Prisma-Modelle), SHK-Office-Edition (ZIP, 1368, 188 Modelle, 350 API-Routen), opengewerk (2496, 152 Drizzle-Tabellen, 581 Tests), opengewerk-haustechnik (1924, 98 Tabellen, 379 Tests), opengewerk-api-spec (39, 11 OpenAPI-Pfade, Apache-2.0), opengewerk-website (100, Astro), opengewerk-kanzlei (18, nur Konzept). Bestand: `maas-office-ai`-Scaffold (81 Dateien, 15 Modelle). ZIP-Hashes/HEADs/Lizenzen: 01/02/10.

**Zellen (sequenziell, Ressourcenlimit 1 readonly):** A01–A03 independent-review, A04/A05/A09 database-engineer, A06/A10/A13 security-engineer (parent-adjudiziert: SHK-Auth ist NextAuth, nicht better-auth; angenommene Exit-Codes verworfen), A07/A08/A11/A12 api-mcp-integration, A14 verifier-gates (echte Läufe nur Scaffold: 7 Tests PASS). A15 = diese Synthese (Lead Architect/Parent).

## Kernbefunde

1. **OpenGewerk-Familie ist das einzige kohärente Single-Data-Model-ERP** (NestJS/Drizzle/PostgreSQL, immutable documents, Journal, RLS/Audit-Chains, Passkey/Argon2, PWA-offline, 581+379 Tests, CI) — aber **AGPL-3.0-only** und Elektro/PV-zentriert; SHK-Gewerke leben im Schwester-Repo (haustechnik `pakete/`), Voice/Agenten/Queue fehlen.
2. **SHK/CarryOS sind CarryOS-SaaS-Plattformen** (NextAuth-beta, Stripe, Vercel/Sentry, Marketing/Growth, Mastra-Cloud-LLM) mit reicher SHK-Oberfläche (350 Routen, Expo-Mobile mit Offline-Queue, DATEV-Export) — aber **Lizenz-widersprüchlich** (kein LICENSE-File; ISC nur in apps/web; SHK-Manifest `proprietary`) und ~5 parallele ERP-Stapel. Direkte Übernahme BLOCKED.
3. **Die api-spec (Apache-2.0) ist der einzige direkt nutzbare Kontrakt** (Kanzlei-API, 11 Pfade, Schemas, Conformance) — ein Kanzlei-Server existiert nirgends (BUILD_NEW).
4. **Nirgends vorhanden:** lokale Voice (SIP/Asterisk/Whisper/Piper = 0–1 Dateien je Quelle), echte Supplier/Manufacturer-APIs (nur Felder/UI/Fixtures), Deep Learning (0 Frameworks; SHK-Embedding ist Hash-Mock), Idempotenz im OG-Journal, Konfliktauflösung in beiden Offline-Ansätzen.
5. **Verifikation limitiert:** Node-24/pnpm-Toolchain der OG-Familie lokal nicht verfügbar (Node 22, kein pnpm) → alle Kandidaten-Builds EXTERNAL_BLOCKED_TOOLCHAIN; MAAS-Scaffold 7/12 Unit-Tests PASS (Rest Import-Blocker, 1 DB-Test mandatsgemäß nicht gelaufen). Keine Funktion wurde ohne Evidenz als fertig markiert.

## Abschlussgate: A / B / C

| | A opengewerk als Kern | B SHK als Kern | C Eigenständiger Kern + Extrakte |
|---|---|---|---|
| Aufwand Pilot | 60–100 PT | 80–140 PT | 90–150 PT (s. 14: 106–185 inkl. Puffer/Abnahme) |
| Sicherheit | Stark (Passkey/RLS/Audit), AGPL-Klärung | Schwächste (NextAuth-beta, Cloud-Telemetrie) | Nach Vorgabe (Geräteauth, Rollen, Audit, Idempotenz) |
| Lizenz | AGPL-Gate | **BLOCKED** (proprietary-Konflikt) | Sauberste (Apache-Spec + Rewrite-Grenze) |
| Wartbarkeit | Gut, fremd fokussiert (Elektro/PV) | Schlecht (heterogen, SaaS-Ballast) | Schlank, eigene Pflege |
| Hardware | Node24/PG/Docker lokal | Node24+Redis+Cloud | Wie A, ohne Cloud-Zwang |
| Integration | Adapter nötig (Supplier fehlen) | Plattformkopplung an CarryOS | Ein Adaptervertrag, gestuft |

**Empfehlung: Variante C** — eigenständiger MAAS-Kern, Apache-2.0-Kanzlei-Spec per API_CONNECT, OG/SHK/CarryOS als Verhaltens-/Datenmodell-Referenz (EXTRACT/Rewrite, kein Codecopy vor Legal-Gates), genau ein führender Bestand je Domäne und **eine** Offline-Strategie (Entscheid P0). A ist die Fallback-Option **nur** mit ausdrücklicher AGPL-Strategie durch den Owner; B ist bis zur Lizenzklärung ausgeschlossen.

## Kritischer Pfad & nächste Aktion

P0-Gates (Lizenzen, Kernentscheid, Toolchain-Build-Nachholen, E-Rechnung-Abnahme, Geräteauth + Mobile-Form) → Kern-Vertikalschnitt (Kunde→Anlage→Auftrag→Monteurbericht→Rechnungsentwurf) → Kanzlei/DATEV → Lager/Fleet/Wartung → Offline-App → lokale Voice → Integrations-Hub (Sandbox) → Pilot-Gates (s. 15-ROADMAP A–Z).

**Dieses Audit endet hier. Produktive Integration, Installationen, Live-Aufrufe und jede Codeübernahme warten auf ausdrückliche Owner-Freigabe.**
