# SUMMARY — MAAS LOCAL CORE MASTER 001

## Tatsächlich nutzbare Abläufe (nachgewiesen)
- **Auth/Config-Härtung + Passwortmigration + Seed-Idempotenz**: laut vorhandenen Berichten/Code vorhanden; nicht neu implementiert.
- **Workflow/Recovery + Büro-/Monteur-Kern + Feld-Review/Revisionen**: vorhandene Integrationstests/Code vorhanden (frühere Berichte). In diesem Lauf regressionsbezogen nicht vollständig neu ausgeführt.
- **Angebotsentwürfe (DRAFT, EUR)**: Liste/Detail/Anlage/Bearbeitung, serverseitige Cent-Kalkulation, Version-Guard, Idempotenz bei Anlage, Beziehungsprüfung. (quotes.integration.test.ts PASS)
- **Etappe 1 (neu in diesem Lauf, API):** eingefrorene Angebotsfassung (`QuoteVersion`) + interne Freigabe, dokumentierte externe Kundenentscheidung (Datum+Referenz, keine Annahme simuliert), kontrollierte Übernahme einer ACCEPTED_DOCUMENTED-Fassung in bestehenden Servicefall/WorkOrder; Retry/Parallel keine Doppel-WOs. (quote-version.integration.test.ts PASS)
- **Backup/Restore (synthetisch):** pg_dump/pg_restore auf isolierter Temp-DB; Datensatzanzahlen nach Restore identisch.

## Teilweise / nicht abgeschlossen
- Etappe 1 UI: Version/Entscheidung/Übernahme noch nicht vollständig in Quotes-UI verdrahtet (API vorhanden).
- Etappe 2 Abrechnungsgrundlagen: NICHT implementiert.
- Etappe 3 Material/einfacher Einkauf: NICHT implementiert.
- Etappe 4 durchgängiger Browser-E2E: BLOCKED (keine Browser-Runtime). Kein Browsernachweis.
- Git-Sicherung: NICHT ausgeführt.

## Offene Grenzen
Keine Produktionsreife, keine Steuer-/Rechtskonformität, keine echte Rechnungsfreigabe/-ausgabe, keine externen Provider/Bestellungen/Zahlungen/Telefonie, keine Offline-Sync.
