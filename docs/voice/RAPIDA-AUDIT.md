# RAPIDA-AUDIT (MAAS-VOICE-00)

Stand: 2026-12-16 | Quelle: `https://github.com/rapidaai/voice-ai` (geklont read-only nach `reference/voice-ai`, Commit-Stand des Clone-Zeitpunkts, kein Code übernommen)

## 1) Kurzfazit
Rapida ist eine **umfangreiche Open-Source Voice-Orchestration-Plattform** (Go/gRPC, Web UI, mehrere APIs, Postgres/Redis, Docker). Sie ist **technisch interessant als Referenz**, aber für MAAS als direkte Runtime **nicht passend** (Lizenz-/Branding-Pflichten, Plattformkomplexität, SaaS-only Features, hoher Betriebsaufwand). **Keine produktive Aktivierung, keine Codeübernahme.**

## 2) Lizenz / Nutzungsrechte (BLOCKER für direkte Übernahme)
- `LICENSE.md`: **GPL-2.0 mit zusätzlichen Bedingungen** (Rapida Additional Terms).
- **Branding-Pflicht:** Rapida-Name/Logo in UI müssen sichtbar bleiben (gilt für `ui/` bzw. UI-Container).
- **Commercial License** nötig für Branding-Entfernung/Closed-Source/Private-Mods ohne Copyleft.
- **SaaS-only Features**: nicht im Open-Source-Teil enthalten; nicht ohne kommerzielle Vereinbarung als Service replizierbar/anbietbar.
- **Contributors-Klausel**: RapidaAI kann künftige Lizenzbedingungen ändern; Beiträge ggf. kommerziell nutzbar.
- **Risiko für MAAS:** White-label/interne SHK-Branding-Anforderung und gewünschte unabhängige Eigenlösung kollidieren mit Branding/License-Terms. => **OWNER_APPROVAL_REQUIRED / Legal Review** vor jeder direkten Nutzung.

## 3) Architektur / Abhängigkeiten (beobachtet)
- Monorepo: `api/assistant-api`, `api/web-api`, `api/integration-api`, `api/endpoint-api`, `ui/`, `pkg/`, `protos/`, `docker/`.
- Sprache/Runtime: Go (`go.mod`, Go 1.26.x laut README), gRPC, Node/Yarn für UI/CI.
- Daten: PostgreSQL, Redis; optional OpenSearch/Document API (`docker-compose.knowledge.yml`).
- Deployment: Docker Compose (`docker-compose.yml`), Nginx, mehrere Services.
- Telephony: Assistant API exponiert **Asterisk AudioSocket (4573)**, **SIP (5090/UDP)**, **RTP 10000-10199/UDP**, **WebRTC 20000-20100/UDP**. Telephony-Channel-Code vorhanden (`api/assistant-api/internal/channel/telephony`).
- STT/TTS/LLM: Provider-/Transformer-Struktur vorhanden (z.B. Deepgram/AWS Normalizer/Transformers, Pipecat End-of-Speech). Konkrete lokale Ollama/Whisper/Piper-Pfade nicht als Standard-Config belegt (Config zeigt primär Service/DB/Redis/Asset/SIP). **Detailprüfung nötig**.

## 4) Self-Hosting / Betrieb
- `just setup-local build-all` / `just up-all` (README). Voraussetzungen: Docker/Compose, Just, Go, Node/Yarn, Process Compose, **16GB+ RAM** empfohlen.
- Viele Container/Services (UI, web/assistant/integration/endpoint/document, postgres, redis, nginx). Für kleines SHK-Büro operativ schwergewichtig.

## 5) Telefonie / Sprache / Latenz (Eignung für MAAS)
- **SIP/Asterisk:** vorhanden (Ports/AudioSocket/Telephony-Code) – positiv als Referenz.
- **Deutsch STT/TTS:** nicht explizit als "out-of-box Deutsch lokal" belegt; providerabhängig.
- **Lokales LLM/Ollama:** nicht als Standardpfad belegt; Integrationsaufwand offen.
- **Barge-in/Unterbrechung:** End-of-speech/turn-detection/pipecat Komponenten vorhanden; reale Latenz/Qualität nicht getestet.
- **Gesprächszusammenfassung/Function Calling/Webhooks:** Plattformseitig grundsätzlich vorgesehen (Assistant/Tools/Webhooks/API-Struktur), aber MAAS-spezifische SHK-Workflows fehlen.

## 6) DSGVO / Datenspeicherung / Sicherheit
- Self-hosting möglich (Daten lokal betreibbar), aber Standard-Compose enthält Dev-Defaults/Secrets (z.B. `secret: rpd_pks`, DB-Passwörter) – härten erforderlich.
- Speicherung in Postgres/Redis/Asset-Store lokal konfiguriert; Aufbewahrung/Löschung/Consent/Recording-Policy für MAAS müssten neu definiert werden.
- Sicherheit: große Angriffsfläche (mehrere APIs/UI/Webhooks/Telephony). Kein CVE-Scan durchgeführt; Abhängigkeiten/Go/Node-Stack müssen separat auditiert werden.

## 7) Kosten / Risiken
- **Softwarelizenz:** Open-Source nutzbar, aber GPL+Zusatzbedingungen/Branding/SaaS-only schränken ein; kommerzielle Lizenz ggf. kostenpflichtig.
- **Betrieb:** hoher Infra-/Wartungsaufwand (mehrere Services, Go/Node Build, 16GB+ RAM, Telephony-Tuning).
- **Risiken:** Lizenzinkompatibilität für gewünschtes White-label, Komplexität, unklare lokale DE-Voice-Qualität, ungeprüfte CVEs.

## 8) Entscheidung (für MAAS)
**Klassifikation: ADAPT_AS_REFERENCE_ONLY / NO_DIRECT_RUNTIME_ADOPTION**
- Nicht als MAAS-Produktivruntime übernehmen.
- Nur als Architektur-Referenz für: SIP/AudioSocket-Port-Design, Call-State-Pipeline, STT/TTS/Tool-Adapter-Trennung.
- MAAS-Voice als schlanker, MAAS-eigener, local-first Adapter-Stack planen (Asterisk/SIP + Whisper + Piper + lokales LLM über Model-Router).
