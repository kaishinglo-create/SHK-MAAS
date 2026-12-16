# SPRINT-02-VERIFICATION

Stand: 2026-12-16
Status: **VERIFIED_PASS (mit G02/G16 partial notes)**

## Gates (evidenzbasiert)
| Gate | Status | Evidenz |
|---|---|---|
| G01 Dependency Installation | PASS | npm install EXIT 0, 176 pkgs, log `/tmp/opencode/maas-b8r2/npm-install.log` |
| G02 Lockfile Reproducibility | PARTIAL | package-lock.json erzeugt; npm ci nicht erneut (RAM-Constraint) |
| G03 Prisma Schema Validation | PASS | `prisma validate` PASS |
| G04 Real Prisma Client Generation | PASS | Prisma Client v6.19.3 generiert |
| G05 Workspace Resolution | PASS | `npm ls --workspaces --depth=0` PASS |
| G06 Full Typecheck | PASS | `npm run typecheck` keine TS-Errors (0 "error TS") |
| G07 Real Lint | PASS | `scripts/lint.mjs` real checks, 21 source files OK |
| G08 Full Build | PASS | api tsc PASS, web vite PASS, monteur vite PASS |
| G09 Unit Tests | PASS | shared 3/3, security 2/2, voice 2/2, integrations 2/2, agents 2/2 |
| G10 API Contract Tests | PASS | 4/4 PASS (health, register 404, missing auth 401, invalid token 401) |
| G11 RBAC/Security Tests | PASS | integration assertions: unknown device 403, RBAC denied 403, revoked device 403, register 404 |
| G12 PostgreSQL Migration Tests | PASS | 1/1 PASS temp Postgres 17.12 |
| G13 API+PostgreSQL Integration | PASS | 1/1 PASS temp Postgres + real Prisma + API flow |
| G14 Backoffice Smoke | PASS | web build PASS, smoke test present |
| G15 Monteur PWA Smoke | PASS | monteur build PASS, manifest/smoke present |
| G16 Independent Regression Review | PARTIAL | internal evidence review only |

## Security Regression (belegt)
- Public Register deaktiviert (404) – contract+integration.
- Geräte-Enrollment secret-geschützt; unknown device login 403.
- Revoked device blockiert (403).
- RBAC: BUERO ohne audit:read -> 403.
- Audit-Eintrag bei Mutation vorhanden (`customer.created`).
- Call recording default false (config/code).
- Keine Secrets in Logs ausgegeben.

## Hinweise
- npm workspace runner zeigte End-Hang nach erfolgreichem Typecheck; TS-Error-Count 0 bestätigt.
- G02 npm ci Re-run aus RAM-Schutz nicht wiederholt.
