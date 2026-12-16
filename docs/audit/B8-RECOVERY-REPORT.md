# B8 Recovery Report

Stand: 2026-12-16

## Maßnahmen (sequenziell, ressourcenschonend)
1. Recovery-Snapshot erstellt: `/tmp/opencode/maas-b8r2/snapshot-20261216-210128` (219 files, tar+sha256).
2. `node_modules` reversibel ausgelagert nach `/tmp/opencode/maas-b8r2/node_modules.bak-20261216-210215` (kein Löschen).
3. `.npmrc` konservativ gesetzt (prefer-offline, maxsockets=2, retries begrenzt).
4. `npm install --no-audit --no-fund --prefer-offline --maxsockets=2` ausgeführt → **EXIT 0**, 176 packages, `package-lock.json` erzeugt.
5. Prisma real generiert: `npm run -w @maas/db generate` → **Prisma Client v6.19.3**.
6. Code-Fixes (bestätigte Ursachen): db tsconfig rootDir/include, web/monteur tsconfig node types, API TS unknown/undefined guards, voice test fixture min-length.
7. Lint Placeholder durch reales Script ersetzt (`scripts/lint.mjs`).
8. Gates ausgeführt (siehe test-evidence.json / SPRINT-02-VERIFICATION.md).

## Ergebnis
- B8: **RESOLVED** (reproduzierbare Install + real Prisma generate + Gates ausgeführt).
- Verbleibendes Restrisiko: G02 `npm ci` nicht erneut ausgeführt (RAM), G16 nur interne Review.
