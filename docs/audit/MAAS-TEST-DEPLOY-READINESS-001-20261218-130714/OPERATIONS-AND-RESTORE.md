# OPERATIONS-AND-RESTORE

## Nachweise (aktueller Stand)

- Frische Migrationen 0001–0011: **PASS** auf isolierter Temp-Postgres (wiederholt in Harness-/Restore-Läufen).
- API-Start + `/health/ready`: **PASS** auf isolierter Temp-DB.
- Browser-Harness (gehärtet): **PASS** für Preflight/Run-Handling (Ports konfigurierbar, Port-Konflikt => Abbruch, Vite `--strictPort`, API/Web/Monteur-Marker-Preflight, eigene Prozessgruppen-Cleanup, Run-Ordner mit Logs/Exit/Result).
- Typecheck/Build: `@maas/web` typecheck PASS, `@maas/web` build PASS (diese Fortsetzung). API/Monteur Typecheck waren im vorherigen Lauf PASS.

## Restore (tatsächlich ausgeführt, isoliert)

- **Ausgeführt** (kein reines Dokumentations-Harness-Ergebnis): temp Postgres 17 Cluster (127.0.0.1:55434, eigener Datadir unter `/tmp/opencode/maas-restore-*`), Source-DB `maas_restore_src`, Dump (`pg_dump -Fc`), Restore in separates Ziel `maas_restore_tgt` (`pg_restore --no-owner --no-privileges`), danach Vergleich. Nur temp DBs; keine bestehende DB überschrieben.
- **Datensatz (schema-konform, über bestehende API/Seed-Helfer):** Seed (Users/Rollen/Devices/Kunden 101/Material/Stock), Servicefall, Arbeitsauftrag, Monteur-Bericht mit 2 Revisionen (Korrektur angefordert, dann intern geprüft), Angebot mit freigegebener + akzeptierter Fassung, Rechnungsentwurf mit Positionen, Zahlung + Storno (Gegeneintrag), Materialbewegung (ACCESS) + aktive Reservierung, Bestellung + Teilwareneingang (GoodsReceipt/Line).
- **Vergleich SRC=TGT:** Tabellen 42/42. Counts identisch: customers 101, service_cases 1, work_orders 1, work_order_reports 1, report_revisions 2, quote_versions 2, quotes 3, invoice_drafts 1, invoice_lines 1, payments 2, payment_allocations 0, material_movements 3, material_reservations 1, material_stock 1, purchase_orders 1, purchase_order_lines 1, goods_receipts 1, goods_receipt_lines 1.
- **Fachwerte identisch:** Report-Revisionen Nr.1 SUBMITTED/CORRECTION_REQUESTED "Erstfassung", Nr.2 SUBMITTED/INTERNALLY_REVIEWED "Zweitfassung"; QuoteVersion ACCEPTED_DOCUMENTED gross 14691; Invoice DRAFT net/tax/gross 12345/2346/14691, Zeile 1.000/12345/12345/2346/14691; Payment ORIGINAL 5000 + REVERSAL -5000 (Grund "Restore-Storno", Referenz auf Original vorhanden); MaterialStock physicalQtyMilli 19000 / reservedQtyMilli 1000; Reservation ACTIVE 1000/1000; PO PARTIALLY_RECEIVED ordered 10000 / received 4000; GoodsReceipt-Line 4000.
- **Migrationsstand:** Keine `_prisma_migrations`-Tabelle in diesem Projekt-Setup (SQL-Migrationen 0001–0011 direkt eingespielt). Belegt durch erfolgreiche Migrationseinspielung + identische Schema-Tabellenzahl 42 in SRC/TGT.
- **Grenzen:** Datensatz deckt die geforderten Kernobjekte ab; nicht jede mögliche Fachkombination (z. B. mehrere Rechnungen/Zahlungszuordnungsziele über zulässige Forderung, da Forderungszuordnung fachlich BLOCKED) wurde befüllt. Keine erfundene Forderung/Zahlungszuordnung erzeugt.

## Restart/Erhalt
- Harness/Restore nutzten frische Starts auf isolierten Temp-DBs. Expliziter "write-stop-start-read" auf persistenter Nicht-Temp-DB für Pilotbetrieb weiterhin separat protokollieren.

## Betriebsvoraussetzungen (vor Pilot prüfen)
- Erstzugang/Device-Enrollment ohne fest eingebaute Zugangsdaten: Admin-Prozess/Seed-Prozedur dokumentieren.
- Benutzer deaktivieren/Zugriff entziehen inkl. Wirkung bestehender Sitzungen: vor Pilot bestätigen.
- Rollen/Objektzugriff Büro/Monteur: serverseitig enforced; Browser-E2E nicht vollständig grün.
- Schutz Login/Enrollment gegen unbegrenzte Versuche: nicht als vollständig nachgewiesen.
- Logs/Healthcheck/kontrollierter Shutdown: Healthcheck vorhanden; Log-Rotation/Monitoring extern.
- HTTPS/LAN/Fernzugang: Zielsystem-abhängig.

## Keine Aktionen
- Keine fremden Dienste gestoppt/konfiguriert.
- Keine produktive DB berührt.
- Eigene temporäre Restore-DB/Cluster bereinigt.
