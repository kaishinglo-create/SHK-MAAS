# ARCHITECTURE – MAAS-Office-AI

Stand: 2026-12-16 | Status: APPROVED_FOR_SCAFFOLD (Implementierung noch nicht gestartet)

## 1. Architekturentscheidung
**Greenfield-Implementierung** in isoliertem Projekt `maas-office-ai/` mit **selektiver Adaption** aus:
- SHK-Office-Edition: SHK-Domänenmodell, UI-IA, API-Schnittmuster, Voice/Agent-Fachlogik (Referenz).
- CarryOS: DB-/RLS-/Job-/Tool-Governance-Muster (Referenz).

CarryOS/SHK-Runtime wird **nicht** als Basis übernommen (SaaS/Multi-Tenant/NextAuth/Stripe/Marketing-Altlast).

## 2. Zielarchitektur (local-first, single company)
```text
[Mobile App (Expo/RN)]      [Backoffice Web (React/Vite)]
        \                         /
         \                       /
          [Fastify API + Zod + RBAC + Audit]
                 |            |         \
                 |            |          [Integration Hub (Adapter+Fixtures)]
                 |            |
      [PostgreSQL + Prisma]  [Workflow/Job Engine (Postgres-backed)]
                 |            |
         [Dateien/Dokumente]  [Agent Runtime + Model Router]
                                      |
                           [Ollama/llama.cpp lokal]
                                      |
                           [Voice: SIP/Asterisk -> Whisper -> Dialog -> Piper]
```

## 3. Komponenten
- **apps/api**: Fastify, REST/JSON, Zod-Validierung, idempotente Commands, Audit, RBAC, Device-Auth.
- **apps/web**: React/Vite Backoffice (keine SaaS-Abhängigkeit), Rollenansichten.
- **apps/mobile**: Expo RN Monteur-App, Offline-Queue, verschlüsselter lokaler Cache, Sync.
- **packages/db**: Prisma Schema/Migrationen/Seed (nur synthetische Testdaten).
- **packages/domain**: Zod-Schemas, Domain-Typen, Statusmaschinen, Freigaberegeln.
- **packages/agent-runtime**: Agent-Registry, Tool-Contracts, Policy/Approval-Gates, Audit, Model-Router.
- **packages/integrations**: Adapter-Contracts für Großhandel/Hersteller/Telefonie/DATEV; Sandbox/Fixtures default.
- **packages/workflows**: persistente Jobs, Retries, Dead-Letter, Idempotency, Scheduler.

## 4. Architekturprinzipien
- Single-tenant by design (Firma Maas) – keine Tenant-Logik in Fachtabellen.
- Local-first/offline-fähig; externe Dienste nur optional über Adapter.
- Keine stillen Seiteneffekte: Bestellungen/Rechnungen/steuerrelevante Aktionen nur mit Freigabe.
- Idempotenz für alle mutierenden Workflow-Schritte (kein Doppelauftrag/-rechnung/-bestellung).
- Append-only Audit-Log für fachlich relevante Aktionen.
- Sicherheitskritische Voice-Fälle: Eskalation statt Reparaturanleitung.

## 5. Datenbank (Startdomänen)
- identity: users, roles, permissions, devices, device_sessions, audit_log
- crm: customers, properties, contacts
- assets: installed_assets, asset_documents, maintenance_intervals
- ops: service_cases, work_orders, appointments, dispatch_assignments, checklists
- materials: articles, stock_items, stock_movements, purchase_requests, purchase_orders
- finance: quotes, quote_items, invoices, invoice_items, payments, dunning_notices
- docs: documents, document_versions, knowledge_chunks, source_refs
- comms: call_events, call_transcripts, message_logs
- automation: jobs, job_runs, workflow_instances, workflow_steps, approvals, dead_letters

## 6. KI / Agent Runtime
- Model-Router: `local-ollama` / `local-llamacpp` Provider; keine hardcoded Cloud-Provider.
- Jeder Tool-Aufruf: Schema-validiert, policy-geprüft, auditiert, timeout/limit.
- Human approval gates: Bestellung, Rechnung/Steuerbeleg, externe Kommunikation mit Rechtswirkung, sicherheitskritische Aktionen.
- RAG nur mit Quellenangabe + Dokumentversion.

## 7. Telefonie (Ziel)
SIP/Asterisk (oder vorhandener Adapter) -> Event -> STT (Whisper lokal) -> NLU/Agent -> Aktion (Case/Termin/Rückruf) -> TTS (Piper lokal).
Gesprächsaufzeichnung default AUS; nur opt-in + Zweckbindung + Löschfrist.

## 8. Nicht-Ziele / Verbote
- Kein UGC-Code/Runtime-Einbau.
- Kein Stripe/NextAuth-Pflicht/SaaS-Abo.
- Keine echte Großhändler/Hersteller-Bestellung ohne Freigabe.
- Keine autonomen Sicherheitsentscheidungen an Anlagen.
