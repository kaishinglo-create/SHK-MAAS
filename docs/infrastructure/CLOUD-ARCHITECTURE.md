# MAAS-INFRA-01 – Cloud/Vercel-First Architektur (Variante C)

Stand: 2026-12-16. Status: Bewertungs-/Planungsdokument. **Nicht empfohlen als Primärpfad für den aktuellen MAAS-Kern.**

## 1. Zielbild (hypothetisch)

Maximal cloudbetrieben: Frontend und stateless APIs auf Vercel, Managed DB/Storage, Cloud-Worker-Mechanik, externe Provider. Ziel wäre geringer lokaler Hardwarebetrieb, aber höherer Plattform-/Migrationsaufwand.

## 2. Mögliche Komponentenplatzierung

| Komponente | Cloud-Option | Bewertung für MAAS-Ist |
|---|---|---|
| Backoffice/Monteur Web | Vercel Static/Functions | technisch einfach (Vite build). |
| Fastify API | Vercel Function/Service (Node) oder Container | möglich, aber Prozess-/Binding-Annahmen prüfen; API ist heute lokaler Langlaufprozess-Kontext. |
| PostgreSQL | Neon/Marketplace Postgres | möglich; Datenstandort/DSGVO/Kosten/Pooling klären. |
| Bestehende DB-Job-Engine | **nicht direkt als Dauer-Worker auf Functions** | braucht separaten Runner (Daemon/extern) oder Redesign. |
| Worker | Vercel Daemon (Beta, prod-only) oder externer Worker | Daemon passt technisch zu Dauerloop, aber Beta/Kosten/Migration. |
| Durable Workflow | Vercel Workflow (Redesign) | ersetzt bestehende Engine-Modellierung. |
| Queue | Vercel Queues (Beta) | ersetzt/dupliziert DB-Queue. |
| Cron/Schedule | Vercel Schedules/Cron | ersetzt lokalen Timer. |
| Dateien | Vercel Blob | passt für Uploads, aber Datenlokation/Kosten. |
| Voice/Webhooks | Vercel Function Endpoints | möglich; Secrets/Compliance prüfen. |
| LLM | AI SDK + AI Gateway / Provider | nur mit expliziter DSGVO/Freigabe-Entscheidung. |

## 3. Warum nicht Primärpfad (Ist-Stand)

1. **Engine-Mismatch:** MAAS-Job/Workflow-Engine ist bewusst Postgres-basiert, transaktional, im API-Kontext. Vercel Functions sind request/response-orientiert; Dauerloops gehören nicht hinein.
2. **Migrationszwang:** Saubere Vercel-native Abbildung würde Daemons/Queues/Workflow/Schedules einführen und damit bestehende Engine-Logik ersetzen/umbauen – laut Mission ohne nachgewiesenen Vorteil und Owner-Freigabe verboten.
3. **Beta-/Betriebsrisiko:** Daemons/Queues/Schedules/Extended-Duration-Teile sind Beta oder haben spezielle Grenzen. Für SHK-Kernbetrieb (Disposition/Arbeitsaufträge/Freigaben) ist lokale Deterministik aktuell robuster.
4. **Datenschutz:** Kunden-, Anlagen-, Sprach- und Auditdaten würden in Cloud-Dienste verlagert; Datenstandort, AVV/TOM, Löschkonzept, Zugriffe müssen zuerst geklärt sein.
5. **Kosten/Lock-in:** Laufzeitkosten (CPU/Mem/Transfer/Storage/DB/Seats) und Plattformkopplung steigen.

## 4. Zulässige Cloud-Teilnutzung (später, optional)

Nur nach Owner-Freigabe und isoliert:
- statische Web-Auslieferung (ohne kanonische Daten)
- nicht-kritische Preview/Docs
- klar abgegrenzte, datensparsame Integrationen

Nicht ohne Freigabe: kanonische DB, Freigabe-/Audit-Kern, Voice-Rohdaten, produktive Worker-Engine.

## 5. Migrationsvoraussetzungen (falls jemals erwogen)

- Nachweisbarer Vorteil (Kosten/Verfügbarkeit/Betrieb) ggü. Hybrid.
- DSGVO/AVV/TOM/Region geklärt.
- Engine-Äquivalenztest: Leasing, Fencing, Idempotenz, Retry, Timeout, Crash-Recovery, Kill-Switch, Audit.
- Rollback-Plan auf lokalen Kern.
- Owner-Freigabe.
