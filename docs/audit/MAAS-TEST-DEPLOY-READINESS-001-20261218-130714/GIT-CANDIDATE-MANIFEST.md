# GIT-CANDIDATE-MANIFEST (Vorbereitung, KEINE Git-Aktion ausgeführt)

- Stand: 2026-12-18 (UTC)
- Branch: `feature/maas-03-automation-engine`
- HEAD: `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e`
- Remote: `origin = /tmp/opencode/shk-maas-remote` (lokaler Pfad, **nicht** als GitHub verifiziert/angenommen)
- Arbeitsbaum: 91 geänderte/ungetrackte Einträge (vorbestehend + dieser Auftrag). **Kein `git add`, kein Commit, kein Push, kein Merge.**
- Secrets-Scan (ohne Werteausgabe): keine offensichtlichen Private-Key/Token-Marker in geänderten Dateien gefunden; `.env.example` enthält Platzhalter. Tatsächliche `.env`-Dateien sind **nicht** im Status; falls vorhanden, niemals committen.

## Klassifikation (Vorschlag, manuell bestätigen)

### Quellcode (26)
- `M` `apps/api/src/app.ts`  sha256=4459a6d4592c55697cebc92f75c66db2917c07d15d46974bacda3285ed24d9aa
- `M` `apps/api/src/engine/service-case-workflow.ts`  sha256=3601ef1f8e1690aba40f37da91b8dbc634951dad7bb39c3bc7615b670bb684f3
- `M` `apps/api/src/engine/workflow-engine.ts`  sha256=8eb42b32bfd50a5176d8982a8f17d4ede71ffc42a06f9438cdb73eb93445f52a
- `M` `apps/monteur/src/App.tsx`  sha256=1e9b5543af27e1f23f12c703343561bfaf383f7ea85f1b67f64ee32838d23781
- `M` `apps/web/src/App.tsx`  sha256=6e55aaa185638876a18c11b50355ed71205f973ede2e5a88fd4c1a1af027b5da
- `M` `apps/web/src/pages/Automation.tsx`  sha256=95da5ab4590fb76b948a61664dd0ce8797c60b0878d59ccc73f4d1a21294007e
- `M` `apps/web/src/styles.css`  sha256=31cbb26eeb027616d1bae91320193d12384f72196d71f9ed6bf2c4b0bb3b88be
- `M` `packages/db/prisma/schema.prisma`  sha256=98e29aae393d9002e54eb9cb4ced2906d67a14b9e04be28b18bbf226b26df33f
- `M` `packages/db/prisma/seed.ts`  sha256=c02e280953352eafb6d9a64b3dd28acff8f91c95008ec613266a5c599bf70e26
- `M` `packages/shared/src/index.ts`  sha256=3d57dd07d1e8a9bbbda163cbde7c1d7b2ad775c1d520f3664e441dd826cbc4a2
- `M` `packages/shared/src/roles.ts`  sha256=b6d91e49f36e554d965294ed953fbd69e59badc510a01528e9bbe73fbf524c4e
- `M` `packages/shared/src/schemas.ts`  sha256=1c583851b5154424f1a3c071a75dcc3362ecc2f77fe688134f5b21c59174de7b
- `??` `apps/api/src/config.ts`  sha256=3d99ffa27277628fafbc426c7f9195ddc37f1dbe9822009123cd4897ba4ffa69
- `??` `apps/monteur/src/api.ts`  sha256=20e2689dba4934f301b290383cbad8700dc9f0495e021e13672ea4d671c963bd
- `??` `apps/web/src/api.ts`  sha256=da79898bb6e120add861dc1aaa2cbda85799211f9a614088584f5318e73538ab
- `??` `apps/web/src/auth.tsx`  sha256=dd84c2e630e6101eef969d472b6116da251a7cc9ef782c68620f8614055faf07
- `??` `apps/web/src/components/MasterDataSelector.tsx`  sha256=c2c2399c36280b65a78c6c7819315354466e69145af5469cd75f459d7d1c1433
- `??` `apps/web/src/pages/Approvals.tsx`  sha256=db971bcff49e32b14d74d352807fb3fe42b3007d5ce1185004f88797bf6ecfe9
- `??` `apps/web/src/pages/InvoiceDrafts.tsx`  sha256=cd4eda193ec55f3c5d2b678041f55d1b6dcbb56ac2ba10083798b068aa80ca61
- `??` `apps/web/src/pages/MasterData.tsx`  sha256=c2b6cc7895722e5d323aa00a021680cebbbf67be276076cf8dfb234de4eeeeb6
- `??` `apps/web/src/pages/Materials.tsx`  sha256=43e87a3001af08f3212e74d05d95ee88a55d4e0d88d6204a4ece860db5932f36
- `??` `apps/web/src/pages/OfficeFlow.tsx`  sha256=83a6986e5eb16c44e9a060948ec01885c596edc093ce6a420af0fb263534f518
- `??` `apps/web/src/pages/Payments.tsx`  sha256=03204e885cfa2cd518d7e945d02683fc211ecec7c96146e1e94c1996c35b316d
- `??` `apps/web/src/pages/Quotes.tsx`  sha256=b24d2c1f611c800431a911cb9330478fe1c0075f0c1fa4aa8ff078ae7ca11194
- `??` `apps/web/src/selectorLogic.ts`  sha256=28d5b73f0366ce2d8821525cbe46b0eff36cbde08351fda85e400128bad7380b
- `??` `packages/shared/src/password.ts`  sha256=43beabcaa2a994bb7004c4ad8fe730de8f6b7aec1ea523f562e417c837dcf9ab ⚠ Name sensitiv – manuell prüfen

### Migrationen (9)
- `??` `packages/db/prisma/migrations/0003_workflow_start_idempotency/`  sha256=DIRECTORY
- `??` `packages/db/prisma/migrations/0004_work_order_report/`  sha256=DIRECTORY
- `??` `packages/db/prisma/migrations/0005_work_order_report_review/`  sha256=DIRECTORY
- `??` `packages/db/prisma/migrations/0006_quote_drafts/`  sha256=DIRECTORY
- `??` `packages/db/prisma/migrations/0007_quote_versions/`  sha256=DIRECTORY
- `??` `packages/db/prisma/migrations/0008_invoice_drafts_payments/`  sha256=DIRECTORY
- `??` `packages/db/prisma/migrations/0009_payment_allocation_correction_ref/`  sha256=DIRECTORY
- `??` `packages/db/prisma/migrations/0010_payment_record_reversal/`  sha256=DIRECTORY
- `??` `packages/db/prisma/migrations/0011_material_ledger/`  sha256=DIRECTORY

### Tests/Harness (27)
- `M` `apps/api/src/app.unit.test.ts`  sha256=77a9ca0cd872a7750d061fa443dfc745431f1499b540641e7b82ef2c87969f5e
- `M` `apps/api/src/engine/engine.integration.test.ts`  sha256=2d5cf9a8431337fe8ef09113b0ef17d6143c82960f69c3f82e5fe49f91566475
- `M` `apps/api/src/engine/hardening.integration.test.ts`  sha256=e3ccb9abd872a9df36a2375d3efd7cc276f18afe78bc54e1309be8de091b9d5a
- `M` `apps/api/src/security.unit.test.ts`  sha256=6ad4d685d360bee2c4971efa3d35252edd9610593195092d2994c9a1912b84de
- `??` `apps/api/src/config.unit.test.ts`  sha256=ebddfac0c9467438be783333c31b8b3614910d7b6970b2efa4f2660346688673
- `??` `apps/api/src/core-flow-002.integration.test.ts`  sha256=c50685f19f93507f914d1c4c0939b1686427bbaa0aedbdfb8623efa92c59ba47
- `??` `apps/api/src/core-flow-003.integration.test.ts`  sha256=b756f8d69c6eebbfad264b211822cee9013ce3ebb4b676a319454f88ea8ab6aa
- `??` `apps/api/src/core-flow.integration.test.ts`  sha256=7edcc7bd107ea86491e8b25cf842a34572489aad891f3f76f6aa396e7b9d9150
- `??` `apps/api/src/cors-origin.unit.test.ts`  sha256=6c1610326cfaf1942c9bcbcc5d06a2c0f86b2c6840d1212915f31056afae9990
- `??` `apps/api/src/field-flow.integration.test.ts`  sha256=3bad1e8039aa1b8836272584cb7b9db38333d3959fd5de506439a19096b958f6
- `??` `apps/api/src/field-review.integration.test.ts`  sha256=ee444de1c65405c3c47e9fa293261a0b5cd38c75903649b0e6fc3654571a98e9
- `??` `apps/api/src/invoice-draft.integration.test.ts`  sha256=e759c1096c2c7acd9f1a1566a7abfd0f6dcc9fd1190dc43889b681701b001f82
- `??` `apps/api/src/material-ledger.integration.test.ts`  sha256=ad7f08ddcc0964f6b6a38c48801ecc02d39d9af3fa55e746597ad85f0235ff16
- `??` `apps/api/src/material-receipt.integration.test.ts`  sha256=a4fb765e12ef8a5b5beefe90bc55dd886316f6a09c706d45f9f52237648ed1aa
- `??` `apps/api/src/material-rollback.integration.test.ts`  sha256=0a74ff49cbe35c939e59edf417951af8a8a76d27c9bd0f84fe160d5eefb0a1be
- `??` `apps/api/src/password-migration.integration.test.ts`  sha256=8e5af84ea48a26e0a2fdeec9e0f2d0bfca29996cba1b12f488c3c59a7bfe0460 ⚠ Name sensitiv – manuell prüfen
- `??` `apps/api/src/payment-record.integration.test.ts`  sha256=d8c8e74ac2172edd478175984e81589bdd6e38e76500a125009a879d0d17d973
- `??` `apps/api/src/payment-reversal.integration.test.ts`  sha256=08f0b78415f571bcb35938ea317fa2f5e455198336134de39c43d4dade196715
- `??` `apps/api/src/quote-version.integration.test.ts`  sha256=cd10c6b9bbfa653983352657a7dadaf9550ed9c369799217d99ae6c7f3495034
- `??` `apps/api/src/quotes.integration.test.ts`  sha256=7003848c0350291363fea8a529d17e123f9b1ba2a5f022a3ce691cb78e3cc298
- `??` `apps/api/src/usability-002.integration.test.ts`  sha256=79e796be9e34906e8afad3a5e1c29d13d86cc17a99b8853227d4a125818e9565
- `??` `apps/api/src/workflow-recovery.integration.test.ts`  sha256=bd4d8ba5354b31626a54aecd8b0f3aaecc13f2c31d53f653c6684f0d04da13e1
- `??` `apps/web/src/selectorLogic.test.ts`  sha256=654efe5d65eb17948e57484206d90c7d7fd8654268f75a2a5b3c9d7f3c26a049
- `??` `e2e/`  sha256=DIRECTORY
- `??` `packages/shared/src/password.test.ts`  sha256=b8eb256f472bd278f44a43867be725c74515a3dcc5621d061e8ffbcdaa6acf30 ⚠ Name sensitiv – manuell prüfen
- `??` `playwright.config.ts`  sha256=66b310720e0ff41520672599f996e96809e1e05211fa45e3f0b4fb85e36cff19
- `??` `scripts/browser-acceptance.mjs`  sha256=ef1ca09b125f177c3f1658d7f84c8af276c5f5b5e6cb15888110dba3e08c3144

### Dokumentation (24)
- `M` `README.md`  sha256=6e88ade40deb66083f6df30b1b103fce3a5cd00471a3838e600b8a57973dee0f
- `M` `docs/SECURITY-CONCEPT.md`  sha256=e3e8a769be42804c2a4f9a661e1510c0994c536274c973f73ff7bee946915190
- `??` `docs/architecture/`  sha256=DIRECTORY
- `??` `docs/audit/MAAS-BROWSER-ACCEPTANCE-001-20261218-110049/`  sha256=DIRECTORY
- `??` `docs/audit/MAAS-CORE-FLOW-001-20261217-053536.md`  sha256=9ff6359708a4d1b5bfe85814226731cc850de548e74283e1f842553431d4da13
- `??` `docs/audit/MAAS-CORE-FLOW-002-20261217-055339.md`  sha256=3a9633f39ed64f35aa73a1182ae750e32c70931e6763d7d12a6bcffd704d24f1
- `??` `docs/audit/MAAS-FIELD-FLOW-001-20261217-081034.md`  sha256=d9d633ec7bd133dcadd6b9d34be235cd2370346618731cd52343faf12c9e9876
- `??` `docs/audit/MAAS-FIELD-REVIEW-002-20261217-083336.md`  sha256=c5c9403a079d9391440d9fb0c999973323c23d7323f4de9774d0a00218b6edd6
- `??` `docs/audit/MAAS-IMPLEMENTATION-20261217-042107/`  sha256=DIRECTORY
- `??` `docs/audit/MAAS-LOCAL-CORE-MASTER-001-20261217-090500/`  sha256=DIRECTORY
- `??` `docs/audit/MAAS-MASTERDATA-UI-001-20261217-063558.md`  sha256=47a6f3e173bad55eb541024f0491b2fdc86299f1a1fb56231c8df324ae3fc8b6
- `??` `docs/audit/MAAS-OFFICE-USABILITY-002-20261217-065647.md`  sha256=c17d74cd8a03f2d08b9bda03d5ecb74d718da68edc15516ddcc2334bb47cc3e4
- `??` `docs/audit/MAAS-OFFICE-USABILITY-002-CLOSURE-20261217-072852.md`  sha256=6dba25e603b060b5d85bd1d473af22321c4195a7878166788852bf748b612157
- `??` `docs/audit/MAAS-P0-SEC-001-20261217-043354.md`  sha256=13f5a3adbaf5971a404351b03abe1373fb5db84315401e1d66d5c95cca3675a0
- `??` `docs/audit/MAAS-P0-SEC-001-CLOSURE-20261217-044045.md`  sha256=f277e6deffe696c944b33b4d4014c2fa7d4f5ce817f19fa37ef26467f17955a0
- `??` `docs/audit/MAAS-P0-SEC-002-20261217-045210.md`  sha256=8f7fa7c3655bf2139fed2dc719faf51f98e810ad63078fff2de034fb62a292d8
- `??` `docs/audit/MAAS-P0-SEC-002-CLOSURE-20261217-051615.md`  sha256=b2166cd17080d779b3cb5eeb7981f636a43a2281a77e32ba30cf84d1f740a8a8
- `??` `docs/audit/MAAS-QUOTE-DRAFT-001-20261217-085216.md`  sha256=e2c3094c5841c230413fc0041c732d9c392d794945d7a950626996bd33a9acd3
- `??` `docs/audit/MAAS-SEED-CLOSURE-20261217-052506.md`  sha256=960e4b1e9eecbdc09f8d9e9d170fc50679ce2d9b4b3d70df0aeef0941a8ce4e5
- `??` `docs/audit/MAAS-SELECTOR-COMPLETION-001-20261217-073710.md`  sha256=a5f88accb46f021c6e50e771bddce5c04463b6df8829b0dc38cda072e6024b21
- `??` `docs/audit/MAAS-UI-CORE-001-20261217-061101.md`  sha256=67c722cb41703a67874410156a908f33c81b87ed741984ae76bcdd12c461e0e0
- `??` `docs/audit/MAAS-WORKFLOW-RECOVERY-001-20261217-062326.md`  sha256=545ee425545fd23b9ceefd64035380203cd6de123c22548423da2691463f712f
- `??` `docs/infrastructure/`  sha256=DIRECTORY
- `??` `docs/planning/`  sha256=DIRECTORY

### Lokale Konfiguration/Manifest (2)
- `M` `package-lock.json`  sha256=e6a84a8f77186476df5560112aa9bb2934911928df0c080817d4fdfa31917143
- `M` `package.json`  sha256=80f86e0cef5a52e165f0af7466780eec12cb3784652dce9a9c1b6d8f12ecfb06

### Generierte Artefakte (NICHT committen) (2)
- `??` `playwright-report/`  sha256=SKIPPED (generated)
- `??` `test-results/`  sha256=SKIPPED (generated)

### Fremd/Unklar (manuell prüfen) (1)
- `M` `env.example`  sha256=MISSING

## Empfohlene Commit-Gruppierung (nur Vorschlag, NICHT ausgeführt)
- Commit 1 (Kernfixes): `apps/api/src/app.ts` (CORS/Idempotenz/Return-Lock), `apps/monteur/src/App.tsx`, zugehörige shared/db-Änderungen nur nach Diff-Prüfung.
- Commit 2 (Migrationen): `packages/db/prisma/migrations/0003_*`..`0011_*` + `schema.prisma` + `seed.ts` (nur wenn fachlich zusammengehörig geprüft).
- Commit 3 (Tests): `apps/api/src/*integration.test.ts`, `apps/api/src/cors-origin.unit.test.ts`, `e2e/*`, `playwright.config.ts`, `scripts/browser-acceptance.mjs`.
- Commit 4 (Doku): `docs/planning/*`, `docs/audit/*`, `README.md`, `docs/SECURITY-CONCEPT.md`, `docs/operations/*`.
- **Nicht committen:** `playwright-report/`, `test-results/`, lokale `.env`, Browser-Downloads, temporäre Logs.
- Vor jedem Commit: `git diff --name-only --cached` prüfen; keine Secrets; fremde/unklare Änderungen separat prüfen.