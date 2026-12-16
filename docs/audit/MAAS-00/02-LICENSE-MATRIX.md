# MAAS-00 / 02 — License & IP Matrix (A02)

> Keine Rechtsberatung. Jede Codeübernahme ist **BLOCKED** bis zur Owner-/Legal-Freigabe mit dieser Matrix. Keine Annahme aus Dateinamen allein.

| Quelle | Nachweis (Datei) | Lizenz (deklariert) | Risiko für MAAS-Übernahme | Klasse |
|---|---|---|---|---|
| CarryOS | **Kein** `LICENSE`/`LICENSE.md` im ZIP (Root + alle Ebenen geprüft); `apps/web/package.json`: `"license":"ISC"`; Root-`package.json`: **kein** license-Feld | Unklar (ISC nur in apps/web) | Mittel–Hoch: ISC ist permissiv, aber Reichweite (gilt sie fürs Gesamtwerk?) unbelegt | **BLOCKED** — Klärung durch Rechteinhaber nötig |
| SHK-Office-Edition | Kein LICENSE-File; `apps/web/package.json` ISC; `packages/plugins/shk/src/manifest.ts`: `license:'proprietary'` | **Widersprüchlich** ISC vs. proprietary | **Hoch**: proprietär würde jede Übernahme untersagen; ISC-Alleinbehauptung darf nicht angenommen werden | **BLOCKED** |
| opengewerk | `LICENSE` = GNU AGPL v3; Root-`package.json` `"license":"AGPL-3.0-only"` | AGPL-3.0-only | Hoch bei Codekopie: Copyleft + Network-Use-Klausel kann bei externer Bereitstellung Offenlegung auslösen. Interne Single-Company-Nutzung mildert, beseitigt Klärungsbedarf nicht | **BLOCKED** (Legal-Review); konzeptuelle Neuentwicklung aus Verhalten/Spec = EXTRACT/REWRITE-Pfad |
| opengewerk-haustechnik | `LICENSE` AGPL-3.0; `"AGPL-3.0-only"` | AGPL-3.0-only | wie opengewerk | **BLOCKED** |
| opengewerk-website | `LICENSE` AGPL-3.0; Astro-Site | AGPL-3.0-only | Für MAAS praktisch irrelevant (Marketing) | DROP |
| opengewerk-kanzlei | `LICENSE` AGPL-3.0 (Repo enthält nur Docs) | AGPL-3.0-only | Dokumentenübernahme nur nach Legal | BLOCKED/ADAPT (Konzept) |
| opengewerk-api-spec | `LICENSE` Apache License 2.0; `package.json` Apache-2.0 | **Apache-2.0** | Niedrig: permissiv mit Attribution/NOTICE; Spec/Schemas nutzbar | **REUSE/API_CONNECT zulässig** (Attribution dokumentieren) |
| maas-office-ai (Scaffold) | Alle `package.json`: license **null** | Undeklariert | Eigenes Projekt — Lizenz durch Owner festlegen (Empfehlung: intern/proprietär oder AGPL-kompatibel, je nach Kernwahl) | OWNER_DECISION |
| Transitive Deps (Auswahl) | NextAuth 5.0.0-beta.32 (CarryOS/SHK), Mastra, Expo, NestJS, Drizzle, better-auth | je Upstream | Beta-Abhängigkeit + Cloud-SDKs (Stripe/Twilio/Sentry/Vercel) sind für MAAS ohnehin DROP (s. 04) | DROP/REPLACE |

## Korrektur zum Vor-Audit

Vorbericht `~/MAAS-00-AUDIT.md` behauptete „Root package.json deklariert ISC" — **falsch** (A01-Verifikation): Root hat kein license-Feld; ISC steht nur in `apps/web/package.json`. Der ISC-vs-proprietary-Widerspruch bleibt bestehen und ist **nicht** durch Annahme auflösbar.

## Konsequenz für die Kernentscheidung

- **Variante B (SHK als ERP-Kern)** scheitert lizenzseitig am proprietär-ISC-Widerspruch → BLOCKED, bis Rechteklärung vorliegt.
- **Variante A (OpenGewerk als ERP-Kern)** ist nur mit AGPL-Strategie (MAAS als AGPL-konformes internes System oder getrennte Rewrite-Grenze) vertretbar → Legal-Gate.
- **Variante C (eigener Kern + Extrakte)** erlaubt: Apache-2.0-Spec direkt (API_CONNECT), AGPL-/proprietärk Code nur als Verhaltensreferenz für Rewrite (kein Copy-Paste) → empfohlener Pfad (s. SYNTHESIS).
