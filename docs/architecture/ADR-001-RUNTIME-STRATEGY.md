# ADR-001: MAAS Runtime-Strategie (Local-first / Hybrid / Cloud)

- Status: **Vorgeschlagen – Owner-Freigabe erforderlich**
- Datum: 2026-12-16
- Auftrag: MAAS-INFRA-01
- Scope: SHK-MAAS (`maas-office-ai`) – Planungs-/Architekturentscheidung, keine Umsetzung

## Kontext

MAAS ist ein eigenständiges, local-first SHK-Betriebssystem (Single Company). Der Ist-Stand (Code) ist:
- Fastify-API (Node >=22), bindet default `127.0.0.1`.
- PostgreSQL/Prisma als kanonischer Store.
- DB-gestützte Workflow-/Job-/Approval-Engine mit Leasing/Fencing/Heartbeat/Retry/Timeout/Dead-Letter/Idempotenz/Kill-Switch/Audit (transaktional).
- React/Vite Backoffice + Monteur-PWA (statische Clients).
- Keine Redis/BullMQ/Next.js/Vercel-Workflow-Integration, keine Live-Provider, keine Cloud-LLM-Pflicht.

Anforderung: portable, eigenständige, möglichst kostengünstige Betriebsarchitektur; keine UGC/CarryOS/Quantum-Currency-Integration; keine kostenpflichtigen Aktionen/Provisionierung/Deployments.

## Entscheidung

**Empfohlene Primärstrategie: Variante A (Local-first) als Basis, mit vorbereiteter Variante B (Hybrid) als kontrolliertem Erweiterungspfad. Variante C (Vercel-first) wird für den MAAS-Kern zurückgestellt.**

### Begründung

1. **Passung zum Ist-Code (höchster Faktor):** Der MAAS-Kern ist ein lokaler, zustandsnaher Monolith (API + Postgres + Engine). Local/Hybrid benötigt keine Engine-Migration.
2. **Engine-Schutz:** Die bestehende Postgres-Workflow-/Job-Engine ist bereits mit Sicherheitsmechanismen implementiert (SKIP LOCKED Claim, Lease-Token/Fencing, Heartbeat, Timeout-Sweep, Retry/Backoff, Dead-Letter, Idempotency-Key, Kill-Switch, transaktionale Step-Transitions, Audit). Migration auf BullMQ/Redis/Mastra/Next.js/Vercel Workflow hätte keinen nachgewiesenen Vorteil und erhöht Risiko.
3. **Datenschutz/Datenhoheit:** SHK-Kunden-, Anlagen-, Sprach-, Freigabe- und Auditdaten bleiben lokal; externe Übermittlung nur explizit freigegeben.
4. **Kosten:** A/B haben geringe laufende Plattformkosten (Hardware/Strom/Backup/Admin). Vercel-first würde Usage-basierte Kosten + Migrationsaufwand + Beta-Risiken einführen.
5. **Vercel-Fit:** Vercel ist stark für stateless HTTP/Frontend. Für MAAS-Kern-Worker wären Daemons/Queues/Workflow relevant, aber teils Beta und architekturändernd (siehe Vercel-Capability-Audit).

## Optionen

### A – Local-first (empfohlen als Basis)
- Kern komplett lokal (LAN). Kein Public Ingress.
- **Pro:** maximale Datenhoheit, einfachstes Betriebsmodell, günstig laufend, offline-fähig.
- **Contra:** Remote-Zugriff fehlt ohne Zusatz; lokale Betriebsdisziplin nötig.

### B – Hybrid (empfohlener Erweiterungspfad)
- Kern lokal/kanonisch; Remote nur über VPN/Zero-Trust-Tunnel + MFA + Reverse-Proxy-Härtung.
- **Pro:** gleicher Kern wie A, praxistauglich für Außendienst/Owner; kontrollierbares Risiko.
- **Contra:** zusätzlicher Gateway-Betrieb.

### C – Vercel-first (zurückgestellt)
- Frontend/API/Worker/Daten cloud-nah.
- **Pro:** weniger lokale Hardware, managed Plattformteile.
- **Contra:** Engine-Mismatch/Migration, Beta/Usage-Kosten, Datenschutz-/Vendor-Risiko. **Nicht Primärpfad.**

## Konsequenzen

### Sofort (Planung)
- Runtime-Profile definieren: `MAAS_RUNTIME_MODE=local|hybrid|cloud`.
- **Eine kanonische Datenquelle** pro Umgebung: lokale PostgreSQL-Instanz (kein paralleler Shadow-Datenbestand).
- Keine Engine-Migration ohne separaten Nachweis + Owner-Freigabe.

### Technische Leitplanken
- Kein ungeschützter Public-Port für API/DB.
- DB-Backups + Restore-Drill vor produktiver Nutzung.
- Job-Worker-Loop/Recovery als expliziter lokaler Betriebsprozess definieren (Claim/Heartbeat/Timeout-Sweep/Reclaim), Kill-Switch-Runbook.
- CI mit ephemeral Postgres, E2E, Security-Scans; Deployments manuell.

### Spätere Trigger für Neubewertung (C oder Teil-Cloud)
- Mehrere Standorte/hohe externe Nutzerlast.
- Verbindlicher Bedarf an managed globaler Skalierung.
- Nachgewiesene Wirtschaftlichkeit inkl. Migration/DSGVO/Betrieb.
- Owner-Freigabe.

## Offene Punkte (Owner-Entscheidung)

1. A-only (LAN) oder A+B (Remote-Zugriff) für Pilot?
2. Standort/Hosting des lokalen Servers (Büro, NAS, VM, RZ).
3. VPN/Tunnel-Standard für Hybrid (self-hosted VPN bevorzugt vs. Zero-Trust-Tunnel).
4. RTO/RPO-Ziel und Backup-Medium.
5. Ob statisches Frontend jemals separat gehostet werden darf (ohne kanonische Daten).

## Referenzen

- `docs/infrastructure/WORKLOAD-INVENTORY.md`
- `docs/infrastructure/VERCEL-CAPABILITY-AUDIT.md`
- `docs/infrastructure/LOCAL-FIRST-ARCHITECTURE.md`
- `docs/infrastructure/HYBRID-ARCHITECTURE.md`
- `docs/infrastructure/CLOUD-ARCHITECTURE.md`
- `docs/infrastructure/HOSTING-COST-MATRIX.md`
- `docs/infrastructure/HARDWARE-REQUIREMENTS.md`
- `docs/infrastructure/REMOTE-ACCESS-SECURITY.md`
- `docs/infrastructure/DEPLOYMENT-GOVERNANCE.md`
