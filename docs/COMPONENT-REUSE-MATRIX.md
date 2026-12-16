# COMPONENT-REUSE-MATRIX – MAAS-00/01

Stand: 2026-12-16 | Grundlage: `../MAAS-00-AUDIT.md` + CarryOS-main.zip + SHK-Office-Edition-main.zip

| Komponente | Quelle | Klassifikation | Aktion | Risiko |
|---|---|---|---|---|
| CarryOS-main.zip | Downloads/CarryOS-main.zip | BLOCKED->AUDITED | Nur als Referenzmuster (RLS/DB/Job/Agent-Core Ideen) | Lizenz/Nutzungsrechte im Kontext klären |
| SHK-Office-Edition-main.zip | Downloads/SHK-Office-Edition-main.zip | AUDITED | Domänenreferenz; keine Runtime-Übernahme | ISC/proprietary Konflikt im Repo, Altlasten |
| CarryOS/SHK Gesamtruntime | beide | REMOVE | Nicht übernehmen | Multi-Tenant/SaaS/Auth/Billing-Altlast |
| NextAuth/Stripe/Vercel/Sentry SaaS | SHK/CarryOS | REMOVE | Entfernt lassen | Verstößt gegen MAAS-Vorgaben |
| SHK Prisma Domänenmodelle | SHK schema.prisma | ADAPT | Single-company, Audit/Idempotenz/DSGVO-Felder ergänzen | Übernahme ungeprüfter Felder |
| SHK Backoffice IA (Seiten) | SHK web dashboard | ADAPT | React/Vite neu aufbauen, IA wiederverwenden | Next.js-spezifische Kopplung |
| SHK API-Route-Formen | SHK app/api | REIMPLEMENT | Fastify+Zod Endpunkte neu | Verdeckte Business-Logik/Fehler |
| SHK Permissions/Rollen | SHK plugin permissions | ADAPT | MAAS-RBAC + Geräteberechtigungen | Zu grobe Rechte |
| Telefon-Agent Notfalllogik/Schema | SHK telefon-agent + voice webhook | ADAPT | Lokalmodel + SIP-Adapter kapseln | Provider-Hardcoding/PII |
| Office/Monteur Agenten | SHK agents | ADAPT | Prompts/Tasks als Referenz, Tools neu | Unkontrollierte Aktionen |
| Mastra/Marketing Agenten | SHK/CarryOS | REMOVE | Nicht übernehmen | Scope/Cloud-Abhängigkeit |
| Worker (Marketing) | SHK worker | REMOVE | Neu: persistente SHK-Workflows | Kein Fach-Workflow |
| Expo Mobile Shell | SHK mobile | ADAPT | Screens/Flows als Startpunkt, Sync/Auth neu | Sehr kleiner Reifegrad |
| Mobile Sync/Auth API Muster | SHK mobile api | ADAPT | Idempotente Sync-Contracts neu | Konflikte/Datenverlust |
| DATEV/XRechnung Artefakte | SHK api/docs | ADAPT | Nur nach Fachprüfung + Freigabeprozess | Compliance-Risiko |
| Großhändler-Integrationen | SHK grosshandel | REIMPLEMENT | Adaptervertrag + Fixtures zuerst | Keine echte Spezifikation |
| Hersteller-Integrationen | SHK hersteller | REIMPLEMENT | Adaptervertrag + Fixtures zuerst | Keine echte Spezifikation |
| Docker local Postgres/Redis | SHK/CarryOS docker | ADAPT | Dev-Infra Vorlage, minimieren/härten | Default-Secrets/unnötige Dienste |
