# MAAS-INFRA-01 – Workload Inventory

Stand: 2026-12-16 (Code-Stand `maas-office-ai`, lokaler Workspace)
Quelle: Read-only Analyse von Code, Schema, `package.json`, `docs/`, `registry/`.

## 1. Zweck

Diese Inventur klassifiziert die MAAS-Komponenten nach Laufzeitprofil, damit die Runtime-Strategie (local / hybrid / cloud) auf tatsächlichen Workloads statt auf Annahmen basiert.

## 2. Komponenten-Inventar

Legende Klassifikation:
- **RR** = Request/Response
- **LR** = Long-running Process
- **BW** = Background Worker
- **DW** = Durable Workflow
- **ST** = Scheduled Task
- **RT** = Realtime Communication
- **PS** = Persistent Storage
- **HW** = Hardware Dependency
- **DS** = Datenschutzanforderung (hoch, betriebs-/personenbezogene Daten)

| Komponente | Ist-Stand (Code) | Klassifikation | Beleg / Hinweis |
|---|---|---|---|
| **React/Vite Backoffice** (`apps/web`, React 19, Vite 6, React Router) | Vorhanden (UI-Shell/Seiten, API-Client). Kein Next.js. | RR (statisch ausgeliefert) + Browser-Client; **DS** | `apps/web/package.json`; UI greift per HTTP auf API zu. |
| **Fastify API** (`apps/api`, Fastify 5, Node >=22) | Vorhandener zentraler HTTP-Entrypoint (`/health`, `/health/ready`, Auth, CRUD, Voice-Events, Automation-Endpunkte). Hört auf `HOST`/`PORT` (Default `127.0.0.1:3001`). | RR; lokaler **LR**-Prozess im Betrieb; **DS** | `apps/api/src/index.ts`, `app.ts`. |
| **Monteur-PWA** (`apps/monteur`, React 19, Vite 6) | Vorhandener separater Client (PWA-orientiert). Offline-Sync im Code noch nicht als Engine umgesetzt. | RR (statisch) + Browser/PWA-Client; **HW** (mobiles Endgerät/Kamera/GPS potenziell); **DS** | `apps/monteur/package.json`, `src/*`. |
| **PostgreSQL/Prisma** (`packages/db`, Prisma 6, PostgreSQL) | Kanonischer Datenstore. Schema enthält Kernstammdaten, Audit, Workflow/Job/Approval/SystemSetting. | **PS** (kanonisch); **DS** hoch | `packages/db/prisma/schema.prisma`, `packages/db/package.json`. |
| **Workflow Engine** (`apps/api/src/engine/workflow-engine.ts`) | Vorhanden, DB-gestützt. Versionierte Definitionen, Instanzen/Steps/Events, Approval-Gates, transaktionale Übergänge, Audit-Log. | DW (durable über DB-Zustand) innerhalb API-Prozess; **PS**; **DS** | `workflow-engine.ts`, Modelle `Workflow*`, `ApprovalRequest`. |
| **Job Engine** (`apps/api/src/engine/job-engine.ts`) | Vorhanden, DB-gestützt (Postgres). Queue/Lease/Heartbeat/Retry/Dead-Letter/Timeout/Kill-Switch. | BW (DB-Queue) + **ST**-nah (`runAfter`); **PS**; **DS** | `job-engine.ts`, Modelle `JobExecution`, `DeadLetterJob`, `SystemSetting`. |
| **Approval Engine** | Als Teil der Workflow-Engine implementiert (ApprovalRequest, Freigabe/Reject, Audit). | DW/RR-Kontrollpunkt; **DS** (Freigabe-Nachweis) | `workflow-engine.ts` (`requestApproval/decideApproval`), `ApprovalRequest`. |
| **Agent Runtime** (`packages/agents`) | Vertrag/Registry vorhanden (z. B. PHONE-ASSIST, DISPATCH-AGENT; `requiresHumanApprovalFor`). Keine autonome externe Ausführung. | RR/Domain-Logik (derzeit synchron/vertraglich); potenziell BW/DW später; **DS** | `packages/agents/src/index.ts`. |
| **Model Router** | Kein eigener Router implementiert. Keine LLM-Provider-Anbindung im Code. | **nicht implementiert / geplant**; potenziell RR (extern) + **DS**-Risiko bei Cloud | Keine Provider-Keys/Router-Module in Code/Deps gefunden. |
| **Voice Engine** (`packages/voice`) | Adapter-Vertrag + Fixture-Provider; API nimmt Call-Events/Summaries entgegen. Recording-Default aus Config (default false). | RR (Webhook/Event-Ingest) + optional externe RT/Telefonie-Anbindung; **HW** (Telefonie-Endpunkt/Provider); **DS** hoch | `packages/voice/src/index.ts`, `app.ts` `/voice/*`, `CallRecord/CallSummary`. |
| **SHK-Fachrechner** | Nicht als eigenes Paket/Modul im Repo gefunden. | **nicht implementiert / geplant**; voraussichtlich RR (pure compute) | Keine Treffer im Codebestand. |
| **Dokumentenerstellung** (Angebote/Rechnungen/PDF) | Nicht implementiert. Roadmap S6. | **nicht implementiert / geplant**; RR/BW + **PS** (Dokumentablage) + **DS** | `registry/roadmap.json` S6. |
| **Dateispeicher** (Fotos/Dokumente/Anhänge) | Keine Blob/S3/Object-Storage-Integration im Code. | **nicht implementiert / geplant**; **PS** + **DS** | Keine Storage-Adapter/Deps. |
| **Offline-Synchronisierung** (Monteur) | Nicht als Sync-Engine implementiert; nur PWA-Client-Grundlage. | **nicht implementiert / geplant**; RT/Sync-ähnlich (später), **HW** mobil, **DS** | `apps/monteur` minimal. |
| **Geplante Provider-Adapter** (`packages/integrations`) | Nur Fixture-Adapter (Supplier/Manufacturer). Keine Live-Anbindungen. | RR (extern, wenn aktiviert); **DS**/Compliance je Provider | `packages/integrations/src/index.ts`. |
| **Auth/Device/RBAC** (`packages/security`, API) | JWT + Device-Enrollment + Rollenrechte + Audit. Kein NextAuth/Cloud-SSO. | RR; **DS** hoch (Identität/Zugriff) | `security` Paket, `app.ts` `/auth/*`, Rollen in `shared`. |
| **Audit-Log** | DB-basiert, Append-ähnliche Ereignisaufzeichnung. | **PS**; **DS** hoch | `AuditLog` Modell, `audit()` Writes. |
| **DB-Migration/Seed** (`packages/db`, Prisma Migrate) | Vorhanden. | ST/Operator-Task (bei Deploy/Bootstrapping), nicht Dauerprozess; **PS** | `db` Scripts. |

## 3. Cross-Cutting-Laufzeitbeobachtungen (Code-Evidenz)

- **Prozessmodell:** ein API-Node-Prozess (`node`/`tsx`) bedient HTTP und enthält die Engine-Logik. Kein separater Worker-Prozess, kein Redis, kein BullMQ, keine externe Queue im Code.
- **Job-Claiming:** atomar per Postgres `UPDATE ... FOR UPDATE SKIP LOCKED` (`claimNextJob`) mit `queue/status/runAfter/priority` Auswahl.
- **Leasing/Fencing:** `workerId` + `leaseToken` + `leasedUntil`; Zustandsübergänge (`markJobRunning/completeJob/failJob`) prüfen Lease/Fence (`LEASE_FENCE_LOST`).
- **Heartbeat/Timeout:** `heartbeatJob` verlängert Lease; `sweepTimedOutJobs` markiert überfällige RUNNING Jobs als Timeout-Fehlerpfad.
- **Retry/Dead-Letter:** exponentielles Backoff, Max-Attempts, `DeadLetterJob` bei Erschöpfung/Lease-Expiry.
- **Idempotenz:** `idempotencyKey` unique + Race-Handling (`P2002`).
- **Kill-Switch:** `SystemSetting` `jobs.kill_switch` blockiert Claims.
- **Workflow-Konsistenz:** explizite Zustandsmaschine (`assertTransition`), DB-Transaktionen, Append-Events, Audit-Log.
- **Security-Default:** API bindet default an `127.0.0.1`; CORS `origin: false`; keine Public-Registration; Device-Enrollment-Secret.
- **Nicht vorhanden:** WebSocket-Server, Cron/Scheduler-Prozess, Object-Storage, Live-Provider, Cloud-LLM-Calls.

## 4. Datenschutz-/Hardware-Hinweise

- **Hohe DS-Anforderung:** Kunden-, Objekt-, Anlagen-, Servicefall-, Termin-, Sprach-/Transkript-, Audit- und Freigabedaten (personen- und betriebsbezogen). Lokale/DE-nahe Verarbeitung und minimale externe Übermittlung sind Standardannahme.
- **Hardware-Abhängigkeit:** Server/VM für API+DB (lokal), Backoffice-Endgeräte (Browser), Monteur-Endgeräte (mobil, ggf. Kamera/Mikrofon/GPS), optional Telefonie-/Audio-Pfad für Voice.
- **Offline-Anforderung:** Monteur-PWA benötigt perspektivisch lokale Queue/Sync-Konfliktstrategie; derzeit Planungsbaustelle.

## 5. Ableitung für Architekturentscheid

- Der aktuelle Kern ist **ein lokaler, zustandsbehafteter Monolith-Back-End** (Fastify + Postgres + DB-Engine) mit **statischen Web-Clients**.
- Er passt natürlich zu **local-first** und zu **hybrid** (lokaler Kern + abgesicherter Remote-Zugriff).
- Ein Vercel-first Umbau wäre für Kern-Workloads ein **Architekturwechsel** (Prozessmodell, Worker-Ausführung, Realtime/Voice, Persistenz, Betrieb), nicht nur Deployment-Umschaltung.
