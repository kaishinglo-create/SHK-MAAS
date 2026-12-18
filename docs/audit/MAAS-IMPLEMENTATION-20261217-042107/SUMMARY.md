# MAAS Implementation Audit — Summary

- **Audit-ID:** MAAS-IMPLEMENTATION-AUDIT-001
- **Projekt (geprüft):** `/home/kaishinglo/maas-office-ai` (Paket: `maas-office-ai`, README: "MAAS-Office-AI / SHK/MAAS")
- **Remote (lokal):** `origin = /tmp/opencode/shk-maas-remote` (fetch/push). Kein GitHub-Remote; Zuordnung zu `kaishinglo-create/SHK-MAAS` **nicht durch Git-Remote belegt** (nur Namens-/Kontextbezug im Auftrag/Repo).
- **Branch/HEAD:** `feature/maas-03-automation-engine` @ `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e` ("test(maas): harden workflow/job engines and add acceptance evidence")
- **Arbeitsstand:** Arbeitsbaum enthält nur vorbestehende ungetrackte Ordner `docs/architecture/`, `docs/infrastructure/` (keine Codeänderungen gegenüber HEAD). Prüfung bezieht sich auf committed HEAD + diese ungetrackten Doku-Ordner (nicht Code).
- **Prüfzeitpunkt:** 2026-12-17 04:21:07 CET (lokal)

## Was nachweislich funktioniert (dieser Lauf)
- Lint: `npm run lint` PASS (25 Source-Dateien geprüft; `scripts/lint.mjs`).
- Unit/Package-Tests (ohne DB): 15/15 PASS (`apps/api/src/app.unit.test.ts`, `apps/api/src/security.unit.test.ts`, `packages/shared/src/roles.test.ts`, `packages/security/src/security.test.ts`, `packages/voice/src/voice.test.ts`, `packages/integrations/src/integrations.test.ts`, `packages/agents/src/agents.test.ts`).
- Web/Monteur Smoke-Tests: 2/2 PASS (`apps/web/src/smoke.test.ts`, `apps/monteur/src/smoke.test.ts`).

## Was der Code tatsächlich enthält (evidenzbasiert)
- Fastify-API mit Health, Device-Enrollment, Login (JWT), RBAC, CRUD für Kunden/Objekte/Anlagen/Servicefälle/Arbeitsaufträge/Termine/Material/Lieferanten/Hersteller, Voice-Event-Endpunkte (Call-Start/End + Summary), Audit-Log-Lesen, Automation-Endpoints (Overview/Workflows/Jobs/Dead-Letter/Approvals/Kill-Switch/Reclaim/Sweep).
- Workflow-Engine + Job-Engine + ServiceCase-Workflow im Code vorhanden (State-Machine, Approval-Gate, Retry/Lease/Fencing/Dead-Letter/Kill-Switch).
- Prisma-Schema für Stammdaten + Workflow/Job/Audit/Voice; 2 Migrationen vorhanden.
- Web-UI: Navigation mit vielen Seiten, aber überwiegend statische Platzhalter ("Grundstruktur angelegt"); nur Automation-Seite versucht echten API-Fetch.
- Monteur-App: statische Platzhalterliste, Manifest vorhanden; kein echter Offline-Sync/Service-Worker implementiert.

## Was nur teilweise/simuliert/geplant ist
- **Simuliert/Fixture:** Voice-Provider (`FixtureVoiceProvider`), Supplier/Manufacturer-Adapter (Fixture), Seed/Tests synthetisch.
- **Nur teilweise:** Stammdaten/Case-CRUD ohne UI-Formulare/End-to-End-Flows; Workflow nur für ServiceCase-Intake bis Freigabe/Persistenz (kein kompletter Geschäftsprozess); Monteur ohne API/Offline/Sync; Doku/Roadmap teils veraltet gegenüber Code.
- **Nicht gefunden:** Angebote/Rechnungen/Zahlungen/Mahnwesen/DATEV/XRechnung, Einkauf/Bestellungen/Wareneingang/Lager/Reservierungen, echte Telefonie/SIP/STT/TTS/Dialog, echte Großhändler-/Hersteller-APIs, KI-Modellruntime (Ollama/llama.cpp), Dokumentenablage/Upload/Versionierung/Suche, LiDAR/ native Sensorik, Backup/Restore/Monitoring/CI-Deploy.

## Die 5 wichtigsten Lücken
1. **Kein durchgängiger Geschäftsprozess (P0/P1):** Anfrage→Angebot→Auftrag→Einsatz→Leistungsnachweis→Rechnung→Zahlung fehlt weitgehend (Angebot/Rechnung/Zahlung/Belegfluss nicht modelliert).
2. **Keine produktive Telefonie/KI-Anbindung (P1, extern blockiert):** nur Fixture/Events im Code; kein SIP/Provider/STT/TTS/Live-Dialog.
3. **Monteur-App/Offline nicht umgesetzt (P1):** keine Auth/API-Anbindung, kein lokaler Sync-Store, kein Konflikt-/Dublettenhandling, kein echter Service Worker.
4. **Integrationen/Einkauf/Lager fehlen (P1, teils extern blockiert):** keine echten Lieferanten-/Hersteller-APIs, keine Bestell-/Wareneingangs-/Bestandslogik.
5. **Betriebssicherheit/Deployment-Reife unvollständig (P0/P1):** Default-Secrets, keine User-/Rollenverwaltung-API, keine Backup/Restore-/Migrations-/Monitoring-Pfade, CORS/Hardening minimal; "ohne Anmeldung" kollidiert mit Datenschutz/Netzexposition.

## Nächstes konkretes Arbeitspaket
**P0-SEC-001 (lokal umsetzbar):** Sicherheits-/Betriebsbasis härten (Secret-Pflicht statt Defaults, Passwort-Hash-Migration/Policy, Session/Device-Management, Audit für Security-Events vervollständigen, env-Validierung fail-fast, CORS/Bind/Exposure-Doku). Abnahme: Start verweigert unsichere Defaults; Tests für Auth/RBAC/Secret-Handling grün.

## Offene Prüfungen
- DB-Integrationstests (`app.integration.test.ts`, `engine.integration.test.ts`, `hardening.integration.test.ts`, `migration.dbtest.ts`) in diesem Lauf **nicht ausgeführt** (RAM knapp, keine parallelen/ressourcenintensiven Läufe). Frühere PASS-Einträge in `registry/test-evidence.json` sind nicht als aktuelle Laufnachweise dieses Audits zu werten.
- Typecheck/Build in diesem Lauf nicht erneut ausgeführt (Ressourcen-/Risikoabwägung; frühere Logs/Registry vorhanden).
- Kein Abgleich mit GitHub-Remote/PRs/CI (Remote lokal, kein Fetch/Clone).

## Berichte / neue Dateien
- Ordner: `docs/audit/MAAS-IMPLEMENTATION-20261217-042107/`
- Neu geschrieben: `SUMMARY.md`, `INVENTORY.md`, `FEATURE-MATRIX.md`, `END-TO-END-FLOWS.md`, `SECURITY-AND-DATA-INTEGRITY.md`, `VERIFICATION.md`, `PRIORITIZED-BACKLOG.md` (dieser Audit).
- Hinweis: `docs/audit/` ist laut `.gitignore` nicht ignoriert; neue Dateien sind lokal erstellt, aber **nicht** committed/push-gesichert.
