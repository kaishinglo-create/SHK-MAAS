# HARDWARE-REQUIREMENTS – MAAS (vorläufig)

Stand: 2026-12-16 | Status: ESTIMATE_ONLY (Benchmark ausstehend)

## PROFILE DEVELOPMENT
- Chromebook/kleiner Laptop, 4 GB RAM.
- Keine schweren lokalen Modelle parallel; sequenzielle Agenten.
- Mock-Provider/kleinstes lokales Modell; nur ein Worker.

## PROFILE SMALL BUSINESS
- Mini-PC/Firmenserver, 32–64 GB RAM, SSD, lokales LAN.
- PostgreSQL + API + Web + kleine lokale Modelle (Ollama) + Telefonie.
- Empfohlen: dedizierte Maschine, tägliche Backups auf separates Medium.

## PROFILE PROFESSIONAL
- Leistungsfähiger KI-Server (RAM/CPU/GPU nach Modellwahl), 64–128+ GB RAM.
- Mehrere parallele Agenten, gleichzeitige Anrufe, Dokumenten-OCR/RAG.
- Separate Backup-/Restore-Strategie, Monitoring.

## Benchmark-Plan (MAAS-01/02)
- Messen: Token/s, Latenz STT/TTS, parallele Calls, RAM/CPU, DB-IO.
- Erst danach verbindliche Mindestanforderungen festlegen.
