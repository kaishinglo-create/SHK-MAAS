# MAAS-INFRA-01 – Hardware-Anforderungen (Local/Hybrid)

Stand: 2026-12-16. Dimensionierung für kleinen SHK-Betrieb (Single Company, 1 Standort, wenige gleichzeitige Nutzer). Vor Pilot mit realer Last validieren.

## 1. Minimum (Pilot / sehr klein)

- **Server:** Mini-PC, 4 Kerne, 16 GB RAM, 256 GB NVMe SSD.
- **Storage:** zusätzliche Backup-Disk/USB oder NAS (mind. 2x Datenmenge).
- **Netz:** stabile LAN-Anbindung, Router/Firewall mit Zugriff auf Port-Forwarding-Regeln (für Hybrid nur falls nötig).
- **USV:** kleine USV für geordnetes Shutdown (Server + Router/Switch).
- **Clients:** vorhandene Büro-PCs/Browser; Smartphones/Tablets für Monteur-PWA.

Geeignet für: 1–5 gleichzeitige Nutzer, geringe Dateimengen, Pilot.

## 2. Empfohlen (Produktiv klein)

- **Server:** 6–8 Kerne, 32 GB RAM, 2x 1 TB NVMe (Mirror) oder 1 TB NVMe + separates Backup-Ziel.
- **DB:** PostgreSQL auf SSD/NVMe; tägliche Backups + optional WAL-Archiv.
- **Netz:** kabelgebundenes LAN für Server, WLAN für Clients; separater Gast-WLAN.
- **USV:** USV mit USB/Netzwerk-Signal für automatisches Shutdown.
- **Backup:** 3-2-1-Regel pragmatisch: 3 Kopien, 2 Medien, 1 offsite/offline (z. B. rotierende USB).
- **Druck/Scan (optional):** lokaler Netzwerkdrucker/Scanner; keine Cloud-Pflicht.

Geeignet für: 5–20 Nutzer, normale SHK-Backoffice-Last, Foto-/Dokumentablage wachsend.

## 3. Reserve für Wachstum

- 64 GB RAM / größerer NVMe bei vielen Dokumenten/Voice-Transkripten/BI.
- separater DB-Host/VM bei hoher Last.
- dediziertes NAS für Dateiablage/Backups.

## 4. Leistungsprofil (abgeleitet aus Ist-Workload)

- API: Node.js/Fastify, CPU leicht bis moderat, RAM moderat.
- DB: PostgreSQL Hauptzustand (Workflow/Jobs/Audit/Kerndaten) – IO-Latenz wichtiger als reine CPU.
- Worker/Engine: läuft im API-Prozess; Last stoßweise (Jobs/Timeout-Sweeps/Reclaims).
- Web/PWA: statische Auslieferung, kaum Serverlast.

## 5. Betriebsanforderungen

- Automatischer Neustart nach Stromausfall (BIOS auto-power-on + systemd).
- Datenträger-Gesundheitsmonitoring (SMART).
- Regelmäßiger Restore-Test.
- Keine DB auf einzelner SD-Karte als Primärspeicher.
