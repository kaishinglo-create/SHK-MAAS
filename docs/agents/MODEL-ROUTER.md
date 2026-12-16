# MODEL-ROUTER (Plan)

Status: NOT_STARTED

## Provider-Schnittstellen
- Ollama (lokal)
- llama.cpp (lokal)
- Deterministic Fixture Provider (Tests/CI)

## Regeln
- Kein Cloud-Fallback ohne explizite Freigabe.
- Keine automatische Übertragung von Kundendaten.
- Keine großen Modell-Downloads ohne Freigabe.
- Timeout/Fallback/Budget/Capability-Check/JSON-Schema-Validation.
