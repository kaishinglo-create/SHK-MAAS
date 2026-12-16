# MAAS-Office-AI

Eigenständiges, local-first KI-Betriebssystem für den SHK-Betrieb Maas (Single Company Edition).

## Status
- MAAS-00 Audit: abgeschlossen (siehe `../MAAS-00-AUDIT.md`)
- Architekturentscheidung: **freigegeben** (Greenfield, selektive Adaption aus CarryOS/SHK)
- Implementierung: **nicht gestartet** (dieser Stand = MAAS-01 Planungs-/Gerüstphase)

## Leitplanken
- Keine UGC-Integration. Keine SaaS-Abos/Stripe/NextAuth-Pflicht. Keine Cloud-LLM-Pflicht.
- Local-first, DSGVO-orientiert, nachvollziehbare Freigaben/Audit-Logs.
- Keine kostenpflichtigen Aktionen, keine Deployments, keine echten Bestellungen/Rechnungen ohne Freigabe.
- Originalquellen bleiben unverändert.

## Struktur
- `docs/` Planungs- und Betriebsdokumente
- `registry/` maschinenlesbare Roadmap/Agent/API/Test/Blocker-Register
- `apps/` (geplant) api/web/mobile
- `packages/` (geplant) domain/db/agent-runtime/integrations
