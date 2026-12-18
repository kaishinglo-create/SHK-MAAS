# REMAINING-BLOCKERS

## Browserabnahme (blockiert offen)
- FAIL: Angebot→Version→dokumentierte Entscheidung→Auftrag→Zuweisung (E2E-Test nicht grün abgeschlossen).
- FAIL: Monteur eigener/fremder Auftrag, Start, Materialverbrauch/Rückgabe, Leistungsbericht/Übergabe (E2E nicht grün).
- FAIL: Berichtskorrektur → neue Fassung → interne Prüfung (E2E nicht grün).
- FAIL: Rechnungsentwurf mit Herkunft + wirksame Ausgabesperre (E2E nicht grün).
- FAIL: Zahlungseingang/Storno + gesperrte Entwurfszuordnung (E2E nicht grün).
- FAIL/teilweise: Workflow-Freigabe/Reject/STOP/Recovery (Reject/Approve UI vorhanden; STOP/Recovery nicht deterministisch über UI im Lauf nachgewiesen).
- FAIL: Reservierung, Bestellentwurf, Teilwareneingang (E2E nicht grün).
- NOT_RUN: kompletter zusammenhängender Kernablauf + finaler Gesamtlauf.

## Fachlich/Prozess
- Forderungszuordnung bleibt fachlich BLOCKED (kein zulässiges Forderungsziel; Rechnungsentwurf keine Forderung) – kein Implementierungsversuch.
- Rechnungs-Ausgabe/Versand/Nummernkreis produktiv: außerhalb Auftrag.

## Git/Betrieb
- Git-Sicherung NICHT erfolgt (nur Kandidatenmanifest). Remote ist lokaler Pfad, nicht GitHub-verifiziert.
- Zielsystem unbekannt (Server/OS/Hostname/Zugriffsweg/TLS/Prozessmanager/DB-Prod). Kein Deploy.
- Restore-Smoke auf separatem Temp-Ziel mit Invariantenvergleich noch sauber zu protokollieren.
- Rate-Limit/Lockout für Login/Enrollment nicht als vollständig nachgewiesen.

## Keine Produktionsreife
