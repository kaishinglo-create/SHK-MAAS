# MAAS-INFRA-01 – Deployment & CI/CD Governance

Stand: 2026-12-16. Planungsdokument. **Keine tatsächlichen Deployments durchführen.**

## 1. Grundsätze

- Manuelle Freigabe vor jedem produktiven Deployment.
- Automatische Production-Deployments standardmäßig **deaktiviert**.
- Reproduzierbare Builds aus getaggtem Commit.
- Test- und Produktionsumgebung strikt getrennt (DB, Secrets, Hosts, Daten).
- Keine Produktiv-/Echtdaten in Tests.
- Keine Unterbrechung laufender MAAS-INT- und Sprint-3-Abnahme durch Infra-Änderungen.

## 2. CI-Plan (GitHub CI)

Pipeline-Stufen (pro PR / main):
1. **Install**: `npm ci` (lockfile-basiert, reproduzierbar).
2. **Lint/Typecheck**: `npm run lint`, `npm run typecheck`.
3. **Unit Tests**: `npm run test:unit`.
4. **DB/Integration Tests**: temporäre PostgreSQL-Testinstanz (ephemeral container/service), Migration + Seed/Test-Fixtures, `npm run test:integration`/`test:db`.
5. **Build**: `npm run build` (API/Web/Monteur/Packages).
6. **Browser-E2E** (bei relevanten Änderungen): Playwright gegen Test-Stack.
7. **Security Scans**: Dependency Audit (`npm audit`/SCA), Secret-Scan, statische Checks; optional Container-Scan falls Images gebaut.
8. **Artefakte**: Build-Logs/Test-Reports als CI-Artefakte.

Merge-Gate: alle Pflichtjobs grün + Review.

## 3. Deployment-Plan (manuell)

- **Staging zuerst** (eigene DB/Secrets): Migration -> Deploy -> Smoke-Test -> Freigabe.
- **Production danach**: manuelles Approval, Wartungsfenster, Backup vor Deploy.
- **Release-Mechanik:** versionierter Tag/Artefakt; identischer Build-Pfad.
- **DB-Migrationen:** forward-only, vor App-Start/kompatibel; kein destruktiver Drop ohne separates Freigabe-Runbook.
- **Rollback:** vorherige Version + DB-Rollback/Restore-Strategie dokumentiert; bei riskanter Migration nur Restore-to-backup.

## 4. Runtime-Profile (konfigurierbar)

Ein Profil pro Umgebung, keine parallelen widersprüchlichen Datenbestände:

- `MAAS_RUNTIME_MODE=local` – LAN-only, kein öffentlicher Ingress.
- `MAAS_RUNTIME_MODE=hybrid` – lokaler Kern + abgesicherter Remote-Zugriff.
- `MAAS_RUNTIME_MODE=cloud` – nur falls später freigegeben; stateless Komponenten getrennt, kanonische Datenquelle explizit.

**Kanonische Datenquelle:** genau **eine** produktive PostgreSQL-Instanz für MAAS-Kerndaten pro aktiver Umgebung. Keine Shadow-DBs, keine bidirektionale Multi-Master-Replikation ohne eigenes Konzept/Freigabe.

## 5. Betriebs-Runbooks (zu erstellen vor Go-Live)

- Start/Stop/Restart (systemd)
- Backup/Restore/Restore-Drill
- Incident/Kill-Switch (Jobs)
- Secret-Rotation
- Device-Sperrung
- Rollback

## 6. Explizite Nicht-Aktionen (dieser Auftrag)

- Kein Vercel-Projekt erstellen.
- Keine Cloud-Ressourcen/Marketplace-DB provisionieren.
- Keine Domains/DNS-Produktivänderungen.
- Kein Auto-Deploy aktivieren.
- Kein Push/Deployment.
