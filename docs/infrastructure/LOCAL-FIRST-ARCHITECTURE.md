# MAAS-INFRA-01 – Local-First Architektur (Variante A)

Stand: 2026-12-16. Status: Planungsdokument (keine Umsetzung/kein Deployment).

## 1. Zielbild

MAAS läuft vollständig im lokalen Netz des SHK-Betriebs. Kein Cloud-Zwang für Kernbetrieb, keine externen LLM-/SaaS-Pflichten. Alle betriebs- und personenbezogenen Kerndaten bleiben standardmäßig on-prem.

## 2. Komponentenplatzierung

| Komponente | Platzierung (lokal) | Betriebsform |
|---|---|---|
| Fastify API (`apps/api`) | MAAS-Server (Mini-PC/NAS/VM) | systemd-Dienst, bindet an LAN-IP oder localhost hinter Reverse Proxy |
| PostgreSQL (kanonisch) | gleicher Server oder dedizierte lokale DB-VM | systemd/Docker, nur lokal erreichbar, kein Public Port |
| Workflow/Job/Approval Engine | im API-Prozess (Ist-Stand) | DB-gestützt, Kill-Switch, Leasing/Fencing/Retry |
| Worker-Ausführung (Job-Claim/Sweep) | lokaler Prozess (API oder separater lokaler Worker-Prozess mit gleicher Engine) | systemd; genau definierte Leader/Concurrency-Regel |
| React Backoffice (`apps/web`) | statisch gebaut, vom lokalen Webserver ausgeliefert | Nginx/Caddy lokal oder API-static hosting |
| Monteur-PWA (`apps/monteur`) | statisch ausgeliefert; auf Geräten installiert (PWA) | Offline-fähige App-Hülle; Sync später |
| Dateispeicher (später) | lokales Filesystem/NAS-Pfad (verschlüsselt/gesichert) | Backup inklusive |
| Voice/Telefonie | Adapter lokal; Provider nur wenn explizit freigegeben | Recording default off; DSGVO-Prüfung |
| Backups | lokale USB/NAS + optional zweites lokales Medium | automatisiert, Restore-Drill |

## 3. Netzwerk & Zugriff

- Kein öffentlicher Ingress. Zugriff nur aus LAN/WLAN (ggf. per VPN ins LAN, siehe Hybrid).
- TLS intern (lokale CA/Caddy internal) oder mindestens abgesichertes internes Netz; bevorzugt HTTPS auch intern.
- Firewall: nur benötigte Ports im LAN (z. B. 443 auf Reverse Proxy). DB-Port nie ins WAN.
- Rollen/Device-Enrollment bleiben verpflichtend (bestehendes Auth-Modell).

## 4. Betrieb

- **Start/Reihenfolge:** PostgreSQL -> Migration/Healthcheck -> API -> Web-Static/Proxy.
- **Autostart:** systemd `Restart=always` für API; DB eigener Dienst.
- **Health:** `/health` (live), `/health/ready` (DB ready).
- **Job-Recovery:** beim Start/periodisch `reclaimExpiredLeases()` und `sweepTimedOutJobs()` ausführen (konkret als lokaler Timer/Worker-Loop); Kill-Switch respektieren.
- **Updates:** manuell freigegeben, Wartungsfenster, vorher Backup, danach Smoke-Test + Rollback-Plan.

## 5. Backup/Restore (Pflicht)

- Nightly `pg_dump` + WAL/Point-in-time falls aktiviert.
- Backup auf separates Medium (NAS/USB), nicht nur gleiche Platte.
- Regelmäßiger Restore-Drill auf Testinstanz (monatlich empfohlen).
- Versionierte Konfig/Env-Sicherung (verschlüsselt).

## 6. Stärken / Schwächen

**Stärken:** maximale Datenhoheit, kein Cloud-Laufzeitzwang, geringe laufende Plattformkosten, offline-tauglich im LAN, passt zum Ist-Code.

**Schwächen:** eigene Betriebsverantwortung (Patches/Monitoring/Backups), Fernzugriff nur über Zusatzlösung, Hardware-Ausfall muss lokal abgefangen werden.

## 7. Fit zum Ist-Stand

Sehr hoch. Entspricht dem aktuellen Prozessmodell (127.0.0.1/LAN-API, Postgres, DB-Job/Workflow-Engine, keine Cloud-Provider-Pflicht). Keine Engine-Migration nötig.
