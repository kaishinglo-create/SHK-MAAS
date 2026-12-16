# INTEGRATION-PLAN – Rapida / Voice (MAAS)

Stand: 2026-12-16 | Status: PLAN_ONLY

## Phase V0 (jetzt, Sprint 2)
- Referenz-Audit abgeschlossen (Rapida geklont, nicht ausgeführt, nicht übernommen).
- MAAS Voice-Contracts in `packages/voice` definieren.
- DB-Modelle `CallRecord`/`CallSummary` + AuditLog.
- API-Events als Fixture-Endpunkte (kein echter SIP-Call).

## Phase V1 (nach Freigabe/Umgebung)
- Lokaler Asterisk/SIP-Lab (separat) + AudioSocket/SIP Adapter-Prototyp.
- Whisper lokal (DE) für STT, Piper lokal (DE) für TTS.
- Model-Router an lokales LLM anbinden.
- Barge-in/Turn-taking testen (Latenz-Messung).

## Phase V2
- PHONE-ASSIST Workflow: Anruferkennung -> Case -> Termin-Vorschlag -> Zusammenfassung.
- Human approval vor verbindlichen Zusagen/externen Aktionen.
- Notfall-Eskalation hart codiert.

## Phase V3 (nur optional)
- Sipgate/externen Provider nur als Adapter, nach Legal/AVV/Kostenfreigabe.

## No-Go Kriterien
- Ungeklärte Lizenz/Branding bei Fremdcode.
- Keine DSGVO/AVV-Klärung bei externem Provider.
- Keine belastbare DE-Sprachqualität/Latenz.
- Keine Auditierbarkeit/Freigabe-Gates.
