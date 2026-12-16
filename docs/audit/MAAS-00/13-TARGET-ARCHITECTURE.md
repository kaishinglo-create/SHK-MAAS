# MAAS-00 / 13 — Zielarchitektur (Phase 3, Vorschlag — Owner-Freigabe erforderlich)

Prinzipien: **ein** führender Datenbestand je Domäne, **eine** Job-Engine, **eine** Mobile-Strategie, local-first, Single-Company, interne Mitarbeiteridentitäten/Rollen, keine öffentliche Registrierung/SaaS-Abos, keine Runtime-Abhängigkeit von CarryOS, keine Cloud-Pflicht.

## Führende Bestände (genau einer je Domäne)

| Domäne | Führend (Referenzquelle) | Übernahme-Modus | Abgrenzung |
|---|---|---|---|
| CRM (Kunde, Objekt/Standort, Lead, Kontakt) | SHK-Modellwelt (`ShkCustomer/Lead/…`) + OG `customers/sites` als Feldreferenz | EXTRACT (Rewrite) | Kein zweites CRM aus CarryOS-CoreCustomer parallel führen |
| ERP/Belege (Auftrag, Angebot, Rechnung, Beleg, Zahlungseingang) | opengewerk `documents/jobs/sites`-Modell (immutable documents) | EXTRACT (Rewrite) | SHK/CarryOS-Invoice nur als Feldreferenz; ein Nummernkreis-System |
| Buchhaltung/Kanzlei | OG `journal*/cash-book` (Impl.) + opengewerk-api-spec (Kontrakt, Apache-2.0) | API_CONNECT + EXTRACT | Föderiert lesend zum Steuerberater; kein paralleler CarryOS-Ledger |
| Anlagen/Wartung/Prüfung | haustechnik `assets/contracts/meterReadings` + OG `state_inspections`-Muster | EXTRACT (Rewrite) | Fachpakete (`pakete/heizung|trinkwasser|…`) als kuratierte Daten, nicht als zweites System |
| Lager/Fleet | SHK `Material/StockMovement/WarehouseLocation/ShkVehicle` | EXTRACT (Rewrite) | OG-`stock.ts` nur vehicle-Flag-Referenz |
| Mitarbeiter/Rollen/Geräte | MAAS-eigen (JWT-Claims-Gerüst vorhanden) + OG-Passkey/Argon2-Muster | BUILD_NEW + EXTRACT | Kein NextAuth; Geräte-Enrollment/Widerruf eigenes Modul |
| Dokumente/Dateien/Datev-Export | MAAS-Storage (lokal), Formate nach OG/SHK-Referenz | ADAPT | GoBD-Festschreibung, Export-Protokoll |

## Systembausteine (schlank, ein Monorepo)

1. **API/Server** (eine Sprache/Framework-Familie; Entscheidung Node-24-basiert, OG-Muster NestJS **oder** Fastify-Scaffold des MAAS-Bestands — nicht beides): REST + api-spec-Kanzlei-Endpunkte, zod-validierte Contracts, Idempotency-Keys auf allen schreibenden Endpunkten.
2. **Persistente Job-Engine** auf PostgreSQL (eigene Queue-Tabellen + Worker, oder bewusst gewähltes Einzel-Framework): Retry/Dead-Letter/Resume, Audit je Lauf. CarryOS-BullMQ-Muster nur als Referenz (kein Redis-Zwang lokal entscheiden).
3. **DB:** PostgreSQL (eine Instanz), RLS-fähige App-Rolle (NOLOGIN-Muster OG), Audit-Chains, Migrationen versioniert; Backup/Restore-Nachtlauf (OG-Docker-Muster als Referenz).
4. **Web-Backoffice:** schlanke SPA/SSR nur für Büro-Domänen (CRM/ERP/Lager/Fleet/Wartung/Finanzen) — IA aus SHK/OG-Seiten als Referenz, keine CarryOS-Platform-UI.
5. **Monteur-App (genau eine):** PWA (OG-Sync-Architektur als EXTRACT) **oder** Expo (SHK als EXTRACT) — Offline-Queue, Konfliktregeln je Entität, gerätegebundene Auth, Foto-/Mess-/Berichts-Erfassung offline, Sync bei Netz.
6. **Voice (BUILD_NEW, Adapter):** SIP/Asterisk-Anker → STT lokal (Whisper-Familie) → Dialog/Intent (lokaler Model-Router) → TTS lokal (Piper-Familie) → Protokoll/Case in CRM. Externe Provider nur als optionale Adapter mit Freigabe; keine Cloud-Pflicht.
7. **Integrations-Hub:** ein Adaptervertrag (Supplier/Manufacturer/DATEV/Kanzlei), Fixtures + Sandbox zuerst, Credentials nur serverseitig, jede externe Aktion freigabepflichtig + auditiert. **Keine** Live-Bestellungen ohne Owner-Freigabe.
8. **Agent-Runtime (minimal):** typisierte Tools, Capability-Tokens (CarryOS-Muster), Human-Approval-Gates, lokaler Model-Router (Ollama/llama.cpp-Pfad), vollständiger Tool-Audit. Keine Mastra-/Marketing-Agenten.
9. **Monitoring/Self-Healing:** Health-Checks, Job-DLQ-Alarmierung in die Exception-Inbox, Backup-Prüfung, keine destruktiven Auto-Fixes.
10. **DL/Prognosen (P2):** erst nach Datenbasis; Schnittstelle als Feature-Store-Anker vorsehen, keine ML-Abhängigkeit im Kern.

## Explizit nicht übernommen

Multi-Tenancy/Entitlements/License-Checks, Stripe/Billing, NextAuth-Zwang, Vercel/Sentry/Analytics-Cloud, Twilio/VAPI als Architektur-Anker, parallele ERP-Stacks (SHK-Altlast), zweite Workflow-Engine, Microservice-Zergliederung.
