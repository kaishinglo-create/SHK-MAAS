# MAAS-00 / 12 — Test Evidence (A14, Phase 4)

**Zelle:** verifier-gates (`ses_d7faa111…`), echte Läufe nur im MAAS-Scaffold (vorhandene Deps, node:test built-in). **Keine Installs, kein Netzwerk, keine DB.**

## Umgebungs-Gates

Lokal: Node v22.23.5, npm vorhanden, **pnpm fehlt**, tsx fehlt. OpenGewerk-Familie fordert Node ≥24 + pnpm@12.4.2 → deren Builds/Tests hier **EXTERNAL_BLOCKED_TOOLCHAIN** (nicht „FAIL" der Quellen). CI-Konfigurationen sind vorhanden (OG 7 Workflows inkl. CI/CodeQL/Release; HT dito; api-spec 5 inkl. static/fixture/live; CarryOS 11; SHK 7) — CI-Grünheit wurde **nicht** extern abgerufen (keine Live-Aufrufe).

## Gezählte Testdateien (find, node_modules exkl.)

| Quelle | Testdateien | Davon ausgeführt |
|---|---|---|
| opengewerk | 581 `*.test.*` | 0 (BLOCKED_TOOLCHAIN) |
| opengewerk-haustechnik | 379 | 0 (BLOCKED_TOOLCHAIN) |
| CarryOS | 275 `.test.ts` (+5 `.mjs`) | 0 (keine Deps) |
| SHK-Office | 111 (106 ts + 5 mjs) + 4 Playwright-spec — Parent-Zählung 110 korrigiert zu 111 | 0 (keine Deps) |
| opengewerk-api-spec | 2 (static/live `.test.mjs`) | 0 (live = externer Server, nicht autorisiert) |
| opengewerk-website/kanzlei | 0 / 0 | — |

## Tatsächlich gelaufen (MAAS-Scaffold, synthetisch, Exit-Codes echt)

| Datei | Ergebnis |
|---|---|
| `apps/web/src/smoke.test.ts` (`node --test`) | **PASS 1/1, Exit 0** |
| `apps/monteur/src/smoke.test.ts` | **PASS 1/1, Exit 0** |
| `packages/shared/src/roles.test.ts` (mit tmp-Resolver-Hook für `.js→.ts`, keine Quelländerung) | **PASS 3/3, Exit 0** |
| `packages/integrations/src/integrations.test.ts` (gleicher Hook) | **PASS 2/2, Exit 0** |
| `packages/agents`, `packages/voice` (zod fehlt) | BLOCKED_TOOLCHAIN (Import-Fehler, **keine** Assertion-Fails) |
| `packages/security` (jose fehlt), `apps/api` ×2 (fastify fehlt) | BLOCKED_TOOLCHAIN |
| `packages/db/src/migration.dbtest.ts` | **nicht gelaufen** (braucht PostgreSQL — Mandat: keine DB) |

**Bilanz:** 4 Dateien / 7 Tests VERIFIED_PASS; 5 Dateien BLOCKED_TOOLCHAIN; 1 DB-Test ausgeschlossen. `node_modules` der Quellen unverändert; Temp-Hooks nur unter `/tmp/opencode/maas-a14/`.

## Was für Abnahme noch fehlt (P0/P1 aus 11)

Toolchain-Provisionierung (Node 24 + pnpm, gefrorene Lockfiles) unter separater Freigabe → OG/HT-Unit-Suiten + CarryOS/SHK-Gates nachholen; MAAS-`test:unit` mit tsx; DB-Tests isoliert (PostgreSQL 17, synthetische Daten); Offline-Sync- und Kanzlei-Conformance-Tests gegen die api-spec-Fixture.
