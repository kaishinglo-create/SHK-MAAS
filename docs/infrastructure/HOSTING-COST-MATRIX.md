# MAAS-INFRA-01 – Hosting-/Kosten-Matrix

Stand: 2026-12-16. **Planungswerte / Schätzrahmen, keine Angebote, keine Provisionierung.** Keine Annahme kostenloser kommerzieller Vercel-Nutzung.

## 1. Vergleich (12 Monate, 1 Standort, kleiner SHK-Betrieb)

| Kostenblock | A Local-first | B Hybrid (lokaler Kern + Remote-Zugriff) | C Vercel-first (hypothetisch) |
|---|---:|---:|---:|
| Einmalig: Server-Hardware | 600–1.400 € (Mini-PC/NAS) | 600–1.400 € | 0–600 € (Client-Geräte bleiben) |
| Einmalig: USV/Netzwerk | 120–350 € | 120–350 € | 0–100 € |
| Einmalig: Setup/Hardening | intern / 500–2.000 € | 800–3.000 € (VPN/Tunnel/Auth) | 1.500–5.000 € (Migrationsumbau) |
| Monatlich: Cloud-Compute | 0 € | 0 € (Kern lokal) | plan-/nutzungsabhängig (Functions/Daemon/Queue/Workflow) |
| Monatlich: Managed DB/Storage | 0 € | 0 € | anbieter-/nutzungsabhängig (Neon/Blob/Logs) |
| Monatlich: Domain/DNS/Tunnel/VPN | 0–10 € | 0–30 € (je nach Lösung) | 0–30 € |
| Monatlich: Backup-Speicher | 5–20 € (lokal/zweites Medium anteilig) | 5–30 € | 10–50 € |
| Monatlich: Strom | ca. 5–15 € (kleiner Server) | ca. 5–15 € | 0–5 € |
| Monatlich: Monitoring/Alerting | 0–20 € | 0–30 € | 0–50 € |
| Betrieb/Admin pro Monat | 2–6 h | 3–8 h | 2–6 h + Plattformkostensteuerung |
| Haupt-Kostentreiber | Hardware/Backup/Admin | + Remote-Access-Betrieb | Usage (CPU/Mem/Transfer/DB/Storage) + Migration |

## 2. Vercel-Kostenhinweise (nur verifiziertes Prinzip)

Vor kalkulierter Cloud-Entscheidung anhand offizieller Pricing-Seiten prüfen:
- Functions: Active CPU + Provisioned Memory, Invocations, Transfer.
- Daemons (Beta): Provisioned Memory läuft mit Instanzlaufzeit; Active CPU bei tatsächlicher Ausführung.
- Queues/Workflow (Beta/Usage): Operationen/Events/Daten/Retention.
- Blob: Storage/Transfer/Operationen.
- Marketplace DB (z. B. Neon): Anbieterplan, Speicher, Compute, Branching, Region, Egress.
- Plan/Seats: Hobby/Pro/Enterprise Unterschiede und kommerzielle Nutzungsbedingungen.

## 3. TCO-Bewertung (qualitativ)

- **A**: niedrigste laufende Plattformkosten, höchste Datenhoheit, moderate lokale Betriebsverantwortung.
- **B**: geringe Mehrkosten gegenüber A, deutlich besserer Praxiseinsatz für Außendienst/Remote, Datenhoheit bleibt.
- **C**: potenziell weniger lokale Hardware, aber höheres Risiko für laufende Usage-Kosten und einmalige Migrationskosten; für Ist-Engine nicht passend.

## 4. Entscheidungsvorlage (Owner)

Freigabe nur wenn für gewählte Variante folgende Punkte beziffert sind:
- erwartete Nutzer/Requests/Jobs pro Tag,
- Datenmenge/Uploadvolumen,
- Verfügbarkeitsziel,
- RTO/RPO,
- Admin-Budget (h/Monat),
- Datenschutzanforderung (Datenstandort/AVV).
