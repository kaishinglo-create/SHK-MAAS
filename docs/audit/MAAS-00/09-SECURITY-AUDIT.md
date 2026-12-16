# MAAS-00 / 09 — Security & Compliance Audit (A13)

**Evidenz-Disziplin:** Die A13-Zelle (`ses_d7fae662…`) lieferte brauchbare Grep-Fakten, meldete aber teils „angenommene" Exit-Codes (tsc/eslint/vitest) — diese werden **nicht** als Evidenz akzeptiert. Auth-/PWA-/Voice-Kernfakten wurden parent-seitig per Grep nachverifiziert (Ergebnisse unten). Keine Secret-Werte ausgegeben.

## Parent-verifizierte Kernfakten

| Quelle | Auth (verifiziert) | Isolation | Audit |
|---|---|---|---|
| CarryOS | `next-auth` (5.0.0-beta.32, 1 package.json-Treffer); keine better-auth-Dateien (0) | tenantId + RLS (s. 05) | AuditLogEntrySchema |
| SHK-Office | `next-auth` (1 Treffer); **kein** better-auth (0) — Zellenangabe „better-auth+Passkey für SHK" ist **falsch** und verworfen | tenantId + `rls.sql` (182/182) | AuditLog + platform-audit-adapter |
| opengewerk | `better-auth` + Passkey/WebAuthn (**51 Dateien**) + Argon2id (`@node-rs/argon2`), `@simplewebauthn/browser` | tenantColumn + RLS, `opengewerk_app NOLOGIN`, Secret-Store (ADR 0010) | audit_entries/chains, privacy/erasure (`access-report`, `customer-erasure`) |
| opengewerk-haustechnik | better-auth (2 Treffer-Refs über Plattform-Packages), Passkey | wie OG (66 ENABLE-RLS) | audit.test.ts, staff-erasure |
| MAAS-Scaffold | JWT HS256 (`jose`), Claims `{sub,role,deviceId,email}`, 12h-Expiry (Code-Lektüre Zelle) | geplant (keine RLS) | `auditEvent()` + audit_log-Modell (Scaffold) |

## Voice/Telephony (A10, parent-verifiziert)

Grep `asterisk|piper|whisper` in `.ts/.tsx/.md`: CarryOS **0**, SHK **1** Datei, OG **0**, HT **0** → **kein lokaler Voice-Stack in irgendeiner Quelle**. Cloud-Anteile: Twilio/VAPI/Bland/sipgate-Treffer CarryOS 37, SHK 15, OG 17 (überwiegend Katalog/Doku/Webhook-Formen). MAAS-Voice-Docs (`docs/voice/`: SIP/Asterisk→Whisper→ assessment→Piper, AudioSocket 4573, SIP 5090/UDP) sind Blueprint ohne Code. KI-Telefonassistent = **BUILD_NEW**.

## Risiken & MAAS-Pflichten

- **Auth:** Keine NextAuth-beta-Übernahme; weder öffentliche Registrierung noch SaaS-Tenant-Isolation als Ziel (interne Mitarbeiteridentitäten + Rollen sind Pflicht, s. Auftrag). OG-Passkey/Argon2-Muster als EXTRACT-Kandidat (AGPL-Gate), MAAS-Gerätebindung (Enrollment, Widerruf, Token-Rotation) BUILD_NEW.
- **RLS/Audit:** OG-/SHK-RLS-Muster (FORCE + NOLOGIN-App-Rolle + Audit-Chains) sind die Referenz; MAAS (single-company) braucht dennoch Mandanten-lose, aber rollengetrennte DB-Rechte + lückenlosen Audit (inkl. Lösch-/Exportvorgängen, DSGVO-Auskunft/Erasure wie OG-Privacy-Pattern).
- **Secrets:** Alle Quellen nutzen `.env.example`-Muster; keine Werte in diesem Audit gelesen. MAAS: Server-generierte Secrets (OG-Docker-Muster), Rotation, kein Secret in Repo/Frontend.
- **Compliance:** GoBD (Beleg-Festschreibung, Storno statt Löschen — OG-Prinzip), DSGVO-Minimierung, DATEV-/Kanzlei-Zugriff nur scoped+protokolliert (api-spec Scopes/Access-Log). **Keine** Konformitätsbehauptung aus Repo-Doku ableiten.
- **Status:** Alle Quellen IMPLEMENTED_UNVERIFIED bzgl. Laufzeit-Sicherheit (kein Build/Test in dieser Umgebung möglich, s. 12); MAAS-Scaffold PARTIAL.
