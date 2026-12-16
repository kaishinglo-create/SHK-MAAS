# MAAS-00 / 14 — Effort Estimation & Variantenvergleich (Abschlussgate-Vorbereitung)

Schätzbasis: Komponenten-Klassen aus 04, Test-/Toolchain-Lage aus 12, Hardware: lokaler Server (Node-24-fähig, PostgreSQL, Docker optional), keine Cloud-Kosten. **Personentage (PT) = erfahrene Entwickler:in, refactor-inclusive**; Spannbreiten statt Punktwerten. Alle Varianten setzen P0-Lizenzen geklärt voraus.

## Variantenvergleich

| Kriterium | A: opengewerk als ERP-Kern | B: SHK-Office als ERP-Kern | C: Eigenständiger MAAS-Kern + Extrakte (Empfehlung) |
|---|---|---|---|
| Entwicklungsaufwand bis Pilot | **60–100 PT** Anpassung (SHK-Gewerke statt Elektro/PV, Voice/Agents/Lager/Fleet fehlen→zukaufen) | **80–140 PT** Ent-SaaS-ierung (Tenant/Stripe/NextAuth/Vercel/Growth entfernen, Konsolidierung 5 ERP-Stapel) | **90–150 PT** Greenfield mit Extrakten (höchster Start, kein Altlast-Ballast) |
| Sicherheit | Passkey/Argon2/RLS/Audit stark; AGPL-Netzklassen klären | NextAuth-beta + OAuth-Breite + Cloud-Telemetrie → größter Härtungsaufwand | Von Anfang an Geräteauth/Rollen/Audit/Idempotenz nach Vorgabe |
| Lizenz | AGPL-3.0-only: nur mit AGPL-Strategie tragfähig (Legal-Gate) | **BLOCKED**: ISC-vs-proprietary-Widerspruch, kein LICENSE-File | Apache-2.0-Spec direkt; AGPL/SHK nur Rewrite-Referenz → sauberste Lage |
| Wartbarkeit | Aktiv gepflegt, ein Datenmodell, Tests (581) — aber Elektro/PV-Fokus, SHK-Fachpakete nur via HT-Repo | Größtes, heterogenstes System (188 Modelle, Marketing-Last), Pflege-Risiko | Schlank, eigene Tests Pflicht (Scaffold: 7/12 Unit-Tests grün, Rest toolchain-blockiert) |
| Hardwarebedarf | Node 24 + PostgreSQL + Docker (Self-Hosted, offline-fähig) | Node 24 (CI) + Redis/Postgres + Cloud-Dienste (Vercel u. a.) | Gleiche Basis wie A, ohne Zwangs-Cloud; lokale Modelle optional dimensionierbar |
| Integrationskomplexität | Kanzlei-API + DATEV als Adapter; Supplier-APIs fehlen überall | Viele Routen, aber proprietäre Plattform-Kopplung (CarryOS-Runtime) | Adaptervertrag einmal, Fixtures→Sandbox→Live gestuft |
| Größtes Risiko | AGPL-Auslegung + Gewerk-Fremdheit (Elektro/PV) | Lizenz + Umbau-Tiefe + 5 parallele ERP-Stapel | Höchster Neuaufwand; Fachwissen muss im Rewrite erhalten bleiben |

## Detail-Spannen (Variante C, bis Pilotabnahme)

| Baustein | Spanne (PT) |
|---|---|
| Kern: DB-Schema-Konsolidierung, Idempotenz, Audit, Migrationen | 15–25 |
| Backoffice (CRM/ERP/Lager/Fleet/Wartung) | 25–40 |
| Buchhaltung/Kanzlei-Server (api-spec) + DATEV/XRechnung/ZUGFeRD-Abnahme | 10–20 (+ externe Fachfreigabe) |
| Monteur-App offline (eine Strategie) | 15–25 |
| Voice lokal (SIP/STT/TTS/Dialog) | 15–25 |
| Integrations-Hub (Supplier/Manufacturer, Fixtures→Sandbox) | 8–15 |
| Agent-Runtime minimal + Monitoring/Backup | 8–15 |
| Tests/Abnahme (inkl. Toolchain-Nachrüstung Node 24/pnpm) | 10–20 |
| **Summe Pilot** | **≈106–185 PT** (inkl. Puffer; ohne DL/P2) |

Hinweis: Spannen sind Audit-Schätzungen ohne Codeabnahme der Kandidaten-Builds (EXTERNAL_BLOCKED, s. 12) — nach Toolchain-Provisionierung sind sie zu schärfen. Keine Kosten für Lizenzen/Cloud in MAAS-Zielbild (AGPL/Apache-2.0-Quellen lizenzkostenfrei; Eigenbau-Lizenz entscheidet der Owner).
