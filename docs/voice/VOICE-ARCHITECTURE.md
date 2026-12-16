# VOICE-ARCHITECTURE (MAAS)

Stand: 2026-12-16 | Status: PLAN_ONLY (keine produktive Telefonie aktiv)

## Ziel
Lokaler, nachvollziehbarer Telefonassistent für Firma Maas (DE), integriert in MAAS-Workflows, mit Freigaben und Eskalationsregeln.

## Referenz-Architektur (MAAS-eigen)
```text
PSTN/SIP Provider
      |
   SIP/Asterisk (oder kompatibler PBX-Adapter)
      |
  Voice Gateway (packages/voice, providerunabhängig)
      |--> Call Event API (/voice/events/*)
      |--> STT lokal (Whisper/whisper.cpp)  [Adapter]
      |--> Dialog/Intent (lokales LLM via Model-Router) [Agent PHONE-ASSIST]
      |--> Tools (Case/Customer/Schedule Vorschlag) [policy-gated]
      |--> TTS lokal (Piper) [Adapter]
      |--> CallSummary + AuditLog + Approval-Tasks
```

## Prinzipien
- Providerunabhängige Schnittstellen (`VoiceProvider`, `Transcriber`, `Synthesizer`, `CallSessionStore`).
- Kein Cloud-Zwang; externe Provider nur optional per Adapter + Freigabe.
- Aufzeichnung default **AUS**. Transkript/Summary nur zweckgebunden.
- Notfall-Keywords (Gasgeruch, Brandgefahr, Wasserschaden etc.) => sofortige Eskalationsregel, keine Reparaturanleitung.
- KI darf keine verbindlichen Zusagen/Bestellungen/Rechnungen final auslösen.

## Schnittstellen (Sprint 2 Vertrag)
- `POST /api/voice/events/call-started`
- `POST /api/voice/events/transcript`
- `POST /api/voice/events/call-ended`
- `POST /api/voice/summaries` (intern/agent)
- CallRecord/CallSummary in DB; AuditLog bei jedem Schritt.

## Betriebsmodi
- **DEV/FIXTURE:** simulierte Call-Events, keine echte Telefonie.
- **LOCAL_PBX:** Asterisk/SIP im lokalen Netz.
- **EXTERNAL_ADAPTER:** Sipgate/andere nur nach Audit/Freigabe/Kostenprüfung.
