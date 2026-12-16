# PROVIDER-COMPARISON (Voice) – MAAS

Stand: 2026-12-16 | Status: PRELIMINARY (keine Live-Tests)

| Option | Typ | Lizenz/Kosten | Datenschutz | Deutsch | SIP/Telefonie | Latenz/Barge-in | MAAS-Eignung |
|---|---|---|---|---|---|---|---|
| Rapida (referenziert) | Full Voice Platform | GPLv2 + Zusatzbedingungen, Branding-Pflicht, SaaS-only Teile; Commercial License ggf. kostenpflichtig | Self-host möglich, aber schwergewichtig | providerabhängig | Ja (SIP/AudioSocket/RTP/WebRTC) | End-of-speech vorhanden, nicht MAAS-getestet | **Referenz only** |
| Asterisk + MAAS Voice Gateway | Lokaler PBX + eigener Adapter | OSS (Asterisk Lizenz beachten) + eigene Entwicklung | lokal kontrollierbar | Whisper/Piper DE möglich (zu testen) | Ja (nativ SIP) | abhängig von lokaler Hardware | **Empfohlen als Ziel** |
| Sipgate (Adapter) | Externer Telefonie-Provider | kostenpflichtig/vertraglich | Drittanbieter/AVV nötig | Providerabhängig | API/SIP je Produkt | extern abhängig | **Optional später** |
| Cloud Voice LLM (z.B. externe Realtime APIs) | Managed | laufende Kosten | Datenabflussrisiko | gut möglich | via Connector | oft gut | **Nicht Default** (widerspricht local-first) |

## Empfehlung
1. MAAS-eigener Voice-Adaptervertrag (jetzt).
2. Lokaler Fixture-Modus für Entwicklung/Tests.
3. Asterisk/SIP + Whisper + Piper lokal als Pilot-Ziel.
4. Externe Provider nur per opt-in Adapter nach DSGVO/Kosten/Freigabe.
