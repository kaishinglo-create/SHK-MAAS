# MAAS-INFRA-01 – Hybrid-Architektur (Variante B)

Stand: 2026-12-16. Status: Planungsdokument (keine Umsetzung/kein Deployment).

## 1. Zielbild

Kanonischer Betriebskern bleibt lokal (API + PostgreSQL + Workflow/Job-Engine + Dateien). Remote-Zugriff für Büro/Monteur/Owner erfolgt **nur abgesichert** über einen kontrollierten Zugangspfad. Keine ungeschützte Veröffentlichung von API oder DB.

## 2. Komponentenplatzierung

| Komponente | Platzierung | Begründung |
|---|---|---|
| API + Engine + PostgreSQL | **lokal** (kanonisch) | Datenhoheit, bestehendes Prozessmodell, Transaktionskonsistenz |
| Backoffice/Monteur Static Assets | lokal ausgeliefert **oder** optional CDN/Vercel Static (nur Frontend) | Frontend stateless; API bleibt lokal/geschützt |
| Dateispeicher | **lokal** (kanonisch) | DSGVO, große Dateien, einfache Backups |
| Remote Access Gateway | abgesicherter Tunnel/VPN-Gateway | kein offener Port auf DB/API direkt |
| Monitoring/Alerts (optional) | extern minimal (Uptime-Ping auf Gateway) oder lokal | darf keine Betriebsdaten enthalten |
| Cloud-LLM/Provider | **nur optional, explizit freigegeben, datensparsam** | standardmäßig aus |

## 3. Abgesicherter Fernzugriff (Referenzmuster)

Bevorzugt (in dieser Reihenfolge, je nach Betriebsfähigkeit):

1. **VPN (WireGuard/Tailscale-Netzwerkmodell) + Geräte-Enrollment**: kein öffentlicher App-Port; nur authentisierte Geräte im Overlay-Netz. 
2. **Zero-Trust Tunnel zu lokalem Reverse Proxy** (z. B. Cloudflare Tunnel) mit starker Auth davor (SSO/MFA) + MAAS-Device/Auth. 
3. **Öffentlicher Reverse Proxy nur mit Härtung**: TLS, WAF/Rate-Limit, IP-Allowlist wo möglich, MFA, kein DB-Port, minimale Angriffsfläche.

Pflichtregeln:
- API nie direkt ohne TLS/Auth ins Internet.
- PostgreSQL niemals öffentlich.
- Admin-Endpunkte zusätzlich einschränken (IP/VPN/Role).
- Audit-Log für Logins, Device-Enrollments, Freigaben, Remote-Admin-Aktionen.

## 4. Sync/Offline-Strategie (Monteur)

- Monteur-PWA arbeitet offline-first mit lokaler Queue (IndexedDB) für Entwürfe/Fotos/Status.
- Sync nur über authentifizierte API-Endpunkte.
- Konfliktstrategie: serverseitige Version/Zeitstempel + fachliche Regeln (z. B. "Server gewinnt bei Freigabestatus", "merge bei Notizen/Anhängen"); keine stille Überschreibung.
- Idempotency-Key pro Sync-Operation.
- Binärdaten (Fotos) separat hochladen, Metadaten referenzieren.

## 5. Betriebsprofil

- `MAAS_RUNTIME_MODE=hybrid`: gleiche kanonische DB, gleiche Engine, zusätzlicher Remote-Access-Layer aktiv.
- Feature-Flags für externe Provider standardmäßig aus.
- Klare Trennung Test/Staging/Produktion (eigene DB/Secrets/Hosts).

## 6. Stärken / Schwächen

**Stärken:** Datenhoheit bleibt lokal; praxistauglicher Außendienst-Zugriff; kleiner Migrationsschritt vom Ist-Stand.

**Schwächen:** Gateway/VPN ist zusätzlicher Betriebs-/Sicherheitsbaustein; externe Tunnel-Lösung kann Anbieterabhängigkeit erzeugen (bei selbstgehostetem VPN geringer).

## 7. Fit zum Ist-Stand

Hoch. Erfordert keine Engine-Migration. Hauptarbeit: Härtung, Betriebsverfahren, Offline-Sync-Konzept, ggf. Reverse-Proxy/Tunnel-Setup.
