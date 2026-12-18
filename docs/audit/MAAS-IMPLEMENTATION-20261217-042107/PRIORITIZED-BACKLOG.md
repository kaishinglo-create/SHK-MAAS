# MAAS Implementation Audit — Prioritized Backlog

Priorisierung: **P0** Datenverlust/unzulässiger Zugriff/falsche Beträge/doppelte Geschäftsvorgänge/kritische Ablaufunterbrechung. **P1** fehlende Kernfunktion für Betrieb. **P2** Komfort/Erweiterung/Optimierung.

## P0

| ID | Problem | Betroffene Dateien/Komponenten | Abhängigkeiten | Abnahmekriterium | Erforderlicher Nachweis |
|---|---|---|---|---|---|
| P0-SEC-001 | Unsichere Default-Secrets/Config-Fallbacks können aktiven Betrieb schwach absichern | `apps/api/src/app.ts`, `.env.example` (nur Referenz), Doku | lokal | API startet nicht ohne gültige `MAAS_JWT_SECRET`/`MAAS_DEVICE_ENROLL_SECRET` (Länge/Setzung geprüft); klare Fehlermeldung | Unit/Integration-Test für Startup-Config-Validation; manueller Startversuch ohne Secrets schlägt fehl |
| P0-SEC-002 | Legacy-SHA256-Passwortpfad / schwacher Seed-Hash | `apps/api/src/app.ts`, `packages/db/prisma/seed.ts` | lokal | Nur starker Hash-Algorithmus für neue/aktualisierte Passwörter; Migration/Kompatibilität dokumentiert | Tests für Hash/Verify + Migrationspfad; kein SHA256-Neuschreiben |
| P0-DATA-001 | Keine Domäne für Rechnung/Zahlung/Nummernkreis/Korrektur => Risiko falscher/manueller Abrechnung | `packages/db/prisma/schema.prisma`, `apps/api/src/app.ts`, `apps/web/*` | lokal (Fachregeln teils extern) | Datenmodell + API für Angebot/Rechnung/Zahlung mit Statusmaschine, immutable Audit-Trail, Idempotenz | DB-Migrationstests, API-Integrationstests, Fachreview-Checkliste (Steuerberater) |
| P0-FLOW-001 | Kein Ende-zu-Ende-Prozess bis bezahlte Rechnung; kritische Brüche/Manuellarbeit | API/Web/DB gesamt | P0-DATA-001 | Nachweisbarer Flow Anfrage->Servicefall->Auftrag->Leistungsnachweis->Rechnung->Zahlung in Testumgebung | E2E-Test mit synthetischen Daten + Audit-Trail pro Schritt |

## P1

| ID | Problem | Betroffene Dateien/Komponenten | Abhängigkeiten | Abnahmekriterium | Erforderlicher Nachweis |
|---|---|---|---|---|---|
| P1-UI-001 | Web-UI überwiegend Platzhalter, keine operativen Formulare | `apps/web/src/App.tsx`, `apps/web/src/pages/*` | API stabilisieren | Kunden/Objekte/Anlagen/Servicefälle/Aufträge/Termine über UI anlegbar/listbar/editierbar | UI-Smoke/E2E gegen lokale API+DB |
| P1-MOBILE-001 | Monteur-App ohne echte Funktion (keine API, keine Rückmeldung) | `apps/monteur/src/App.tsx` | Auth/Sync-Design | Monteur sieht zugewiesene Aufträge, meldet Status/Zeit/Material zurück | Integrationstest + manueller Geräte-/Browser-Test lokal |
| P1-OFFLINE-001 | Offline-Sync fehlt (lokaler Store, Konflikte, Dubletten, Retry) | neue `apps/monteur/*`, API Sync-Endpunkte, DB | P1-MOBILE-001 | Offline erfasste Rückmeldung wird nach Reconnect idempotent synchronisiert | Tests für Konflikt/Dubletten/Retry/Restart |
| P1-WORKFLOW-001 | Workflow nur ein ServiceCase-Szenario; kein Worker/Trigger-System | `apps/api/src/engine/*`, `apps/api/src/app.ts` | lokal | Jobs/Workflows laufen über definierten Worker mit Retry/Recovery/Observability | Integrationstest Crash-Recovery + Lease-Fencing + DLQ (neu ausgeführt) |
| P1-PROC-001 | Einkauf/Lager/Wareneingang/Reservierung fehlt | Prisma/API/UI | lokales Domänenmodell | Materialbedarf -> Bestellung -> Wareneingang -> Lagerbewegung -> Auftragsbezug nachvollziehbar | Migration + API/DB-Tests |
| P1-DOC-001 | Dokumente/Upload/Version/Rechte/Suche fehlen | neue Doc-Komponente/API/DB | Storage-Entscheid | Upload/Download/Versionierung mit RBAC und Audit | Integrationstests + Berechtigungs-Tests |
| P1-VOICE-001 | Telefonie nur Fixture/Ingest, kein echter Provider-Flow | `packages/voice/*`, `apps/api/src/app.ts` | **BLOCKED extern** (SIP/Provider/Zugänge) | Eingehender echter Anruf erzeugt CallRecord + Summary + Übergabeoption | Provider-Sandbox-Testprotokoll + Vertrags-/Secrets-Konfig |
| P1-INT-001 | Großhändler/Hersteller nur Fixture | `packages/integrations/*`, API/UI | **BLOCKED extern** (Spezifikation/Zugang) | Mindestens ein realer Read-Flow (Katalog/Preis/Verfügbarkeit) mit Fehlerbehandlung | Contract-/Sandbox-Tests mit realem Testkonto |
| P1-OPS-001 | Backup/Restore/Migrationsbetrieb nicht abgesichert | `scripts/*`, Doku, DB | lokal | Dokumentierter + getesteter Backup/Restore-Pfad, Restore in Temp-DB erfolgreich | Protokoll + automatisierter Restore-Test |
| P1-SEC-003 | Fehlende Auth-Härtung (Rate-Limit/Lockout/User-Lifecycle) | `apps/api/src/app.ts`, `packages/security/*` | lokal | Rate-Limit/Lockout aktiv; User/Device deaktivierbar | Security-Tests |

## P2

| ID | Problem | Betroffene Dateien/Komponenten | Abhängigkeiten | Abnahmekriterium | Erforderlicher Nachweis |
|---|---|---|---|---|---|
| P2-UX-001 | Dashboard/KPIs statisch | `apps/web/src/App.tsx` | P1-UI-001 | KPIs aus echten API-Daten, leere Zustände korrekt | UI-Test |
| P2-AI-001 | Agenten/Model-Router/Tool-Execution fehlen | `packages/agents/*`, neue Runtime | Modell/Hardware-Entscheid | Lokaler Modellaufruf mit Policy/Approval/Cost-Log | deterministische Tests mit Mock + lokaler Smoke |
| P2-OBS-001 | Monitoring/Health/Tracing begrenzt | API/Infra | P1-OPS-001 | strukturierte Logs, Metriken, Alarmgrenzen | Runbook + Smoke |
| P2-CI-001 | Keine CI-Workflows | `.github/workflows` (neu) | Repo-Remote/Policy | Lint/Typecheck/Unit/Integration in CI reproduzierbar | CI-Run grün |

## Blocker-Mapping
- **Lokal ohne externe Zugangsdaten umsetzbar:** P0-SEC-001/002, P0-DATA-001 (technisch), P0-FLOW-001, P1-UI-001, P1-MOBILE-001, P1-OFFLINE-001, P1-WORKFLOW-001, P1-PROC-001, P1-DOC-001, P1-OPS-001, P1-SEC-003, P2-UX-001, P2-OBS-001, P2-CI-001.
- **Durch fehlende Provider-/Lieferantenzugänge blockiert:** P1-VOICE-001, P1-INT-001, reale DATEV/XRechnung-Produktivabnahme.
- **Durch Hardware/externe Validierung blockiert:** Feldtest Monteur-Geräte/Scanner/Kamera/LiDAR, Performance-Benchmark lokaler Modelle, steuerrechtliche Konformitätsprüfung.
