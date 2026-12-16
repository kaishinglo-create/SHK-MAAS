# PILOT-READINESS – MAAS

Stand: 2026-12-16 | Status: NOT_READY

## Ziel
Pilotbetrieb mit ausschließlich synthetischen Testdaten: vom Kundenanruf bis Rechnungsentwurf.

## Pflicht vor Pilot
- [ ] B1/B2 geklärt (Quellen/Lizenz) – B1 erledigt, B2 Freigabe erteilt (dokumentieren)
- [ ] Geräteauth + RBAC produktiv
- [ ] Audit-Log + Backup/Restore geprüft
- [ ] Kernworkflow idempotent
- [ ] Telefonie-Fixtures + Eskalationsregeln getestet
- [ ] Rechnungsentwurf nur mit Freigabe
- [ ] Keine echten Kundendaten importiert

## Synthetische Pilotfälle
1. Heizungsausfall (Notfall-Eskalation)
2. Heizungswartung
3. Wärmepumpenservice
4. Sanitärreparatur
5. Materialbestellung (nur Vorschlag/Freigabe, kein Echtauftrag)
6. Angebotsanfrage
7. Rechnungsstellung

## Go-Live Voraussetzungen (Firma Maas)
- Rechts-/DSGVO/AVV-Prüfung, Aufbewahrungskonzept
- echte Integrationszugänge + Verträge (Telefonie/Großhandel/Hersteller/DATEV)
- Hardware-Benchmark bestanden
- Backup/Restore erfolgreich getestet
- Benutzer-/Rollen-/Geräteliste freigegeben
- Notfallprozess geschult
