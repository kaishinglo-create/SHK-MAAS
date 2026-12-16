# MAAS-00 / 11 — Gap Analysis (P0/P1/P2)

## P0 — blockiert jede produktive Integration (vor MAAS-01-Umsetzung zu schließen)

| # | Lücke | Evidenz | Owner-Gate |
|---|---|---|---|
| P0-1 | Lizenz SHK (ISC vs. proprietary, kein LICENSE-File) | 02-LICENSE-MATRIX | Rechteklärung Rechteinhaber |
| P0-2 | Lizenzstrategie AGPL-Familie (Kern-Übernahme oder Rewrite-Grenze) | 02 | Legal-Entscheid |
| P0-3 | Kernentscheidung A/B/C (SYNTHESIS) | 04, 13, 14 | Owner-Freigabe |
| P0-4 | E-Rechnung/DATEV fachliche Abnahme (Empfänger-Praxistest offen, OG-README #133) | 06 | Steuerfachliche Freigabe |
| P0-5 | Build-Verifikation der Kandidaten (Node-24/pnpm-Host fehlt lokal; alle Builds EXTERNAL_BLOCKED) | 12 | Toolchain-Provisionierung (getrennte Freigabe, kein Install in Audit) |
| P0-6 | Geräteauthentifizierung + interne Rollen (Enrollment/Widerruf) — in keiner Quelle produktiv nachgewiesen | 09 | Architektur-Freigabe |
| P0-7 | Mobile-Formwahl (PWA **oder** Expo) + Offline-Konfliktregeln | 08 | Architektur-Freigabe |
| P0-8 | Idempotenz (OG-Journal ohne Idempotency-Key; Sync ohne Konfliktkonzept) | 05, 08 | Design-Vorgabe im MAAS-01 |

## P1 — für Pilotbetrieb erforderlich

| # | Lücke | Anmerkung |
|---|---|---|
| P1-1 | Lokaler KI-Telefonassistent (SIP/Asterisk/Whisper/Piper) — BUILD_NEW, keine Quelle hat Code | Blueprint in `docs/voice/` (AudioSocket, RAPIDA-Audit) als Input |
| P1-2 | Supplier-/Manufacturer-Adapter (echte Protokolle/Zugänge fehlen) | Vertrag+Fixtures zuerst; Live = EXTERNAL_BLOCKED |
| P1-3 | Persistente Job/Workflow-Engine (Idempotenz, Retry, Dead-Letter, Resume) | OG hat keine Queue; CarryOS-Muster EXTRACT |
| P1-4 | SHK-Prüf-/Wartungspakete als Daten (HT-`pakete/` heizung/trinkwasser/… nur als Referenz; Inspektionen fehlen in HT) | Fachdatenpflege-Prozess definieren |
| P1-5 | Kanzlei-Server zur api-spec (11 Pfade) implementieren + Conformance-Test | Apache-2.0-Spec nutzbar |
| P1-6 | Fleet-Vertiefung (Fahrzeuglager, Bestückung, Scans) über SHK-Modell hinaus | Barcode/Scan in SHK-Mobile vorhanden (Referenz) |
| P1-7 | Backup/Restore-Nachweis + Update-Pfad (OG-Docker-Muster als Referenz) | Ohne Restore-Test kein Pilot |

## P2 — nach Pilot / optional

- Deep Learning/Prognosen (Materialbedarf, Ausfallrisiken) — erst nach sauberer Datenbasis; aktuell 0 DL-Frameworks in allen Quellen.
- KI-Bild-/Foto-Auswertung (SHK foto-ki-Referenz) lokal oder adapterbasiert validieren.
- Erweiterte Hersteller-Katalogsynchronisation, Fahrzeug-Telematik, Predictive Maintenance.
- Mandantenfähigkeit ist **explizit kein Ziel** (Single-Company) — nicht als Lücke führen.
