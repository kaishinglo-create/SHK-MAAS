# MAAS-00 / 15 — Master Roadmap A–Z (kritischer Pfad bis Pilot)

Reihenfolge nach Abhängigkeit, nicht Alphabet. **MAAS-01-Start erst nach Owner-Freigabe (P0-Gates).** Keine produktive Integration vor Abnahme-Gates.

## Phase 0 — Entscheidungen (P0)
- **A** Lizenz SHK klären (ISC/proprietary) · **B** AGPL-Strategie festlegen · **C** Kernvariante A/B/C freigeben (Empfehlung C) · **D** Mobile-Formwahl (PWA **oder** Expo) + Offline-Konfliktregeln · **E** Toolchain bereitstellen (Node 24 + pnpm, gefrorene Lockfiles) + Builds der Kandidaten nachholen

## Phase 1 — Kern (P0/P1)
- **F** DB-Konsolidierung je führendem Bestand (13) + Idempotenz + Audit-Chains + RLS/App-Rolle · **G** Geräteauth + interne Rollen (keine öffentliche Registrierung) · **H** Job-Engine (persistente Queue, Retry/DLQ/Resume) · **I** Backoffice-Vertikalschnitt: Kunde→Objekt→Anlage→Auftrag→Monteurbericht→Rechnungsentwurf (synthetische Daten, E2E-Test)

## Phase 2 — Fachmodule (P1)
- **J** Angebote/Rechnungen/Belege (immutable, Storno, Nummernkreise) · **K** Lager/Fleet (Material, Bewegungen, Fahrzeugbestückung) · **L** Anlagen/Wartung/Prüfung (Fachpakete heizung/trinkwasser/elektro/…) · **M** DATEV/XRechnung/ZUGFeRD (Abnahme + Empfänger-Praxistest) · **N** Kanzlei-Server (api-spec 11 Pfade, Conformance) · **O** Integrations-Hub (Supplier/Manufacturer: Fixtures → Sandbox → freigegebene Live-Adapter)

## Phase 3 — Feld & Stimme (P1)
- **P** Monteur-App offline (Sync, Konflikte, Foto/Messung) · **Q** Offline-Abnahme ohne Netz (Baustelle) · **R** Lokale Voice (SIP→Whisper→Dialog→Piper→Protokoll) · **S** Telefon-Abnahme (Anruf-Szenarien, Eskalation, Datenschutz)

## Phase 4 — Agenten/Monitoring (P1/P2)
- **T** Agent-Runtime minimal (Tools, Capability, Human-Freigaben, Audit) · **U** Monitoring/Backup/Restore-Nachweis · **V** Exception-Inbox + Self-Healing-Guardrails (kein destruktives Auto-Fix)

## Phase 5 — Abnahme (Pilot-Gate)
- **W** Vollständige Gates: Builds, Unit/Integration/E2E, RLS-/Security-Audit, Offline-Test, Restore-Test · **X** Pilotbetrieb mit synthetischen → echten Daten (gestuft, freigabepflichtig) · **Y** Schulung/Betriebshandbuch + Superuser-Geräteprozess · **Z** Betriebsabnahme + P2-Plan (DL/Prognosen, Telematik) erst nach Pilotdaten

## P0/P1/P2-Kurzliste

- **P0:** Lizenzgates (SHK, AGPL), Kernentscheid, Toolchain-Builds, E-Rechnung-Abnahme, Geräteauth-Design, Mobile-Formwahl, Idempotenz-Design.
- **P1:** Kern-Vertikalschnitt, Kanzlei-Server, DATEV, Lager/Fleet, Wartungspakete, Offline-App, lokale Voice, Integrations-Hub (Sandbox), Backup/Restore.
- **P2:** Deep Learning/Prognosen, Foto-KI lokal, Telematik, erweiterte Katalog-Syncs.
