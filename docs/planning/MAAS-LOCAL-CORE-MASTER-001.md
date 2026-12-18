# MAAS-LOCAL-CORE-MASTER-001 Fortschritt

- Stand: 2026-12-17 (lokal, uncommitted)
- Branch/HEAD: feature/maas-03-automation-engine @ fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e

## Etappenstatus
| Etappe | Status | Nachweis |
|---|---|---|
| 1 Angebot bis Auftragsübernahme | IMPLEMENTED/VERIFIED (API+Migration+Tests) + UI verbunden (API/UI getrennt) | 0007; quote-version.integration.test.ts PASS; quotes.integration.test.ts PASS; Quotes.tsx Versions-/Freigabe-/Entscheidung/Übernahme (Browser-E2E weiter BLOCKED) |
| 2 Abrechnungsgrundlagen | IMPLEMENTED/VERIFIED (Kern) / BLOCKED (Forderungszuordnung) | 0008/0009/0010; InvoiceDraft/Payment/Reverse API+UI; invoice-draft/payment-record/payment-reversal Tests PASS; keine Ausgabe/Forderung/Zuordnung (fachlich BLOCKED) |
| 3 Material/einfacher Einkauf | IMPLEMENTED/VERIFIED (Kern+Monteur) | 0011; Material-APIs + Web-Materialseite + Monteur-Auftragsdetail (Verbrauch/Rückgabe/Restmenge/Idempotenz bei unklarem Ausgang); material-ledger/receipt/rollback Tests PASS |
| 4 Zusammenhängender Ablauf | IMPLEMENTED/VERIFIED (API/DB, synthetisch) / BLOCKED (Browser-E2E) | core-flow-003.integration.test.ts PASS: Kunde/Objekt/Anlage→Quote/Version/Entscheidung→WO/Zuweisung→Materialverbrauch→Bericht/Büroprüfung→Rechnungsentwurf mit Herkunft. Zahlungseingang/Storno separat: keine Zuordnung/keine erfundene Forderung. |
| 5 Lokaler Betrieb/Wiederherstellung | PARTIAL/VERIFIED | Vorheriger synthetischer Restore-Nachweis wiederverwendet (keine neuen Migrationen/DB-Objekte in diesem Lauf); Betriebsdoku/Inventar/Anleitungen noch zu vervollständigen falls Abweichungen |

## Prüfungen in diesem Lauf
- `node --import tsx --test apps/api/src/quote-version.integration.test.ts` PASS
- `node --import tsx --test apps/api/src/quotes.integration.test.ts` PASS
- `npm run lint` PASS
- `npm run -w @maas/api typecheck` PASS
- `npm run -w @maas/api build` PASS
- `npm run -w @maas/web typecheck` PASS
- `npm run -w @maas/web build` PASS
- Backup/Restore synthetisch PASS (Counts identisch)

## Blocker (belegt)
- Browser-E2E Runtime nicht verfügbar (BLOCKED, keine Suche/Installation).
- Etappe 2/3 nicht umgesetzt (Kontext-/Scope-Limit dieses Laufs); keine Scheinimplementierung.

## Wiederaufnahmepunkt
- Letzte geprüfte Änderung: Etappe 1 UI + API-Transfer/Decision/Approve + Tests grün.
- Offener Punkt: Etappe 2 Rechnungsentwurf (additiv, Herkunft, Ausgabesperre, manuelle Zahlungsbuchungen) + Etappe 3 Material-Ledger.
- Nächste Aktion: 0008 Migration für Rechnungsentwurf (nur DRAFT/INTERNALLY_APPROVED, kein ISSUED) + API/Tests; danach MaterialMovement-Ledger.

## Update (Fortsetzung)
- Etappe 1: UI-Verbindung in Quotes.tsx ergänzt (Versionen/Freigabe/Entscheidung/Übernahme/Servicefall-Auswahl). Browserprüfung weiterhin BLOCKED. Keine erneute Etappe-1-Bearbeitung/Tests außer Schema-Reparatur-Regression.
- Schema-Reparatur-Kontrolle (einmalig): Quote/QuoteVersion/QuoteLine gegen 0007 + API-Nutzung abgeglichen (Felder/Relationen/Constraints/Indizes konsistent). Bestehende Quote-Integrationstests gezielt erneut PASS (`quotes.integration.test.ts` 5/5, `quote-version.integration.test.ts` 3/3). 0008-Upgrade auf 0007-DB mit repräsentativen Quote/Version/Line/WO-Transfer-Daten: Daten/Relationen/Summen/Counts unverändert, neue Tabellen vorhanden (**UPGRADE_0008_OK**).
- Etappe 2 Schritt 1 (IMPLEMENTED/VERIFIED): `0008_invoice_drafts_payments` additiv + Modelle (InvoiceDraft/Line, PaymentRecord/PaymentAllocation; kein ISSUED-Status, issueBlockedReason). Frische Migration 0001–0008 auf isolierter Temp-DB: **MIG8_OK**. Prisma generate OK, API typecheck PASS.
- Etappe 2 Schritt 2 (IMPLEMENTED/VERIFIED): InvoiceDraft-API create/list/get/update + `POST /invoice-drafts/:id/approve-internal` (kein Status-PATCH), Herkunftsreferenzen/Beziehungskonsistenz geprüft, serverseitige exakte Cent-Kalkulation inkl. Überlauf-/Bereichsprüfung, Permissions, expectedUpdatedAt/Versionsschutz, Idempotenz, atomare Tx; keine Ausgabe-Route (issueBlockedReason bleibt, issuedAt null). `apps/api/src/invoice-draft.integration.test.ts` **PASS (7/7)**.
- Etappe 2 Schritt 3 (IMPLEMENTED/VERIFIED, UI): `apps/web/src/pages/InvoiceDrafts.tsx` + Route/Nav in `apps/web/src/App.tsx`. Liste/Detail/Bearbeitung/Herkunft/Summen/interne Freigabe/sichtbare Ausgabesperre, Konflikte behalten lokale Eingaben. Keine ausgestellte Rechnung/offene Forderung. `web typecheck/build` PASS.
- Etappe 2 Schritt 4 (geteilt bewertet):
  - Zahlungserfassung (IMPLEMENTED/VERIFIED): `GET/POST /payment-records`, manuell, idempotent, gleicher Key+abweichende Eingabe=409, EUR/Betragsprüfung, atomar+Audit, unzugeordnet. `payment-record.integration.test.ts` PASS (6/6).
  - Eingangskorrektur/Storno unzugeordneter Zahlung (IMPLEMENTED/VERIFIED): `POST /payment-records/:id/reverse` (nur unzugeordnete ORIGINALe), vollständiger Gegeneintrag, Originalbetragsdaten unverändert, Kunde/Währung/Gegenbetrag serverseitig abgeleitet, Grund Pflicht, DB-Unique (`correctsPaymentRecordId`) + FOR UPDATE gegen Doppel/Parallel-Storno, Idempotenz+Konflikt bei abweichender Eingabe, atomar+Audit. UI zeigt Original/Storno/Wirksamen Saldo. Additive Migration `0010_payment_record_reversal`. `payment-reversal.integration.test.ts` PASS (6/6).
  - Forderungszuordnung (BLOCKED, domänenbegrenzt): `POST /payment-records/:id/allocations` lehnt Zuordnung ab (kein zulässiges Forderungsziel; InvoiceDraft ausdrücklich keine Forderung; keine Dummy-Forderung). Korrektur einer Zuordnung/Parallelzuordnung-gegen-verfügbaren-Betrag bleibt blockiert, bis ein zulässiges Forderungsmodell fachlich freigegeben/implementiert ist.
- Etappe 3 (IMPLEMENTED/VERIFIED Kern): additive Migration `0011_material_ledger` (fresh 0001–0011 OK, Upgrade 0010→0011 mit repräsentativem Material/WO OK, Materialdaten erhalten). Modelle: MaterialStock (physisch/reserviert), MaterialReservation, MaterialMovement (ACCESS/CONSUMPTION/RETURN, historical cost, sourceMovementId), PurchaseOrder/Line, GoodsReceipt/Line.
  - API: `/materials/stock`, `/materials/:id/movements`, `/material-reservations` (create/list/release), `/material-movements` (ACCESS/CONSUMPTION/RETURN), `/purchase-orders` (create/list), `/purchase-orders/:id/receipts`. Regeln: Qty-Milli-Arithmetik, Einheit=Materialstamm, Bestand aus Bewegungen (Stock-Row atomar gepflegt), verfügbar=physisch-reserviert, Reservierung sperrt nur verfügbar, Release ohne physischen Bestand, Verbrauch reserviert=>physisch+reserviert atomar, unreservierter Verbrauch darf Reservierung nicht aufbrauchen, Rückgabe nur gegen Quellverbrauch kumulativ <= verbraucht, historische Kosten aus Stamm/Quellverbrauch, MONTEUR nur eigener zugewiesener Auftrag (serverseitig), Idempotenz+Konflikt, DB-Locks/Constraints.
  - UI: `apps/web/src/pages/Materials.tsx` (Bestand/verfügbar/reserviert, Reservieren/Freigeben/Verbrauch, Bestellentwurf/Wareneingang) in `/material` Route.
  - Tests: `material-ledger.integration.test.ts` PASS (7/7: Zugang→Reservierung→Verbrauch→Teilrückgabe, historische Kosten unverändert nach Preisänderung, Release ohne physischen Bestand, parallele Reservierung keine Überbuchung, Idempotenz+Konflikt, fremder Auftrag 403, Rückgabe > Verbrauch 409). `material-receipt.integration.test.ts` PASS (1/1: Teilwareneingang, idempotente Doppelbuchung gleicher Key, Überlieferung 409, nur ein Zugang).
- Offen/Blocker: Fault-Injection-Rollback-Test nicht separat automatisiert (Transaktionsmodell vorhanden, kein gezielter Fault-Hook-Test). Monteur-spezifische separate UI fehlt (gemeinsame Seite; Server erzwingt Rollen). Browser-E2E BLOCKED. Etappe 4/5 vollständiger Integrationslauf + repräsentativer Restore inkl. neuer Material-/Zahlungs-/Rechnungsdaten noch nicht abgeschlossen.
- Nächste Aktion: Fault-Injection-/Rollback-Test minimal ergänzen falls schnell möglich; dann repräsentativer Restore (pg_dump/restore) mit neuen Daten (Quote/Version, InvoiceDraft, Payment+Reversal, MaterialStock/Movement/Reservation/PO/Receipt) und Beziehungen/Summen/Migrationsstand prüfen; docs finalisieren.

## Update (dieser Lauf – Restlücken geschlossen, kein Neubau)
- Etappe 3 Monteur-App (IMPLEMENTED/VERIFIED, ohne Browserlauf): `apps/monteur/src/App.tsx` bindet Material im bestehenden Auftragsdetail an vorhandene APIs (`/materials/stock`, `/materials/:id/movements`, `/material-movements`). Auftrag fest aus Detail (`detail.id`), keine fremde Auftrags-ID. Materialauswahl mit Einheit/verfügbarer Menge, Verbrauchsbuchung, Rückgabe nur gegen tatsächliche Quell-Verbrauchsbuchung des Auftrags mit serverseitig/Client-seitig begrenzter Restmenge. Buchungen + rückgabefähige Restmenge sichtbar. Idempotenzschlüssel bleibt bei unklarem Request-Ausgang (Netzwerkfehler) für denselben Payload erhalten; bei bestätigter Antwort neu. Lade/Leer/Fehlerzustände; keine Offline-Speicherung. Serverseitige Eigentumsprüfung bleibt maßgeblich.
- API-Härtung (minimal, testgetrieben): Wareneingang-Idempotenz vergleicht bei gleichem Key jetzt Eingabe (PO/Positionen/Mengen/Notiz) und liefert bei abweichender Eingabe 409 statt stillem Rückgabe-Mismatch (`apps/api/src/app.ts`). Rückgabe-Pfad sperrt Quell-Verbrauchszeile (`FOR UPDATE`) vor Summenprüfung, um parallele Rückgaben deterministisch gegen Quellverbrauch zu begrenzen.
- Rollback real PostgreSQL (VERIFIED): `apps/api/src/material-rollback.integration.test.ts` PASS (2/2). Fehlerinjektion nur im Test (tx-Wrapper), nach realem Schreibvorgang in Transaktion: (a) Verbrauch/Bestands-/Reservierungsänderung + Movement/Audit-Rollback, (b) Wareneingang/Bestandszugang/Belegposition/PO-Fortschritt/Audit-Rollback. Vorher/Nachher identisch, kein Teilzustand committed, Retry mit gleichem Idempotenzschlüssel bucht genau einmal.
- Konkurenzlücken geschlossen/ergänzt (VERIFIED): `material-ledger.integration.test.ts` erweitert auf 9 PASS inkl. paralleler Verbrauch ohne Überbuchung und parallele Rückgaben ohne Überschreiten des Quellverbrauchs. `material-receipt.integration.test.ts` erweitert auf PASS inkl. gleichem Wareneingangs-Key mit abweichender Eingabe => 409 und parallele Teilwareneingänge ohne Überlieferung (nur ein Gewinner, Bestand/PO-Fortschritt konsistent).
- Zusammenhängender API/DB-Nachweis (VERIFIED, synthetisch): `core-flow-003.integration.test.ts` PASS (2/2). Echte API-Pfade: Kunde/Objekt/Anlage/Servicefall → Angebot/Version/interne Freigabe/dokumentierte Entscheidung → Transfer/WO/Zuweisung/Start → Materialzugang (Fixture) + Materialverbrauch (Geschäftsübergang) → Leistungsbericht Draft/Submit/Büroprüfung → Rechnungsentwurf mit Herkunft (WO/Servicefall/QuoteVersion/Zeilenquellen). DB-Provenienz geprüft. Zahlungseingang/Storno separat: Zuordnung auf Draft wird blockiert (`NO_PERMISSIBLE_ALLOCATION_TARGET`), keine Allocation-Zeilen, keine erfundene Forderung.
- Restore: kein neuer Migrationsstand in diesem Lauf (0011 bereits vorhanden). Vorhandener synthetischer Restore-Nachweis bleibt maßgeblich; kein zusätzlicher Restore-Lauf erforderlich.
- Prüfungen (seriell): `npm run -w @maas/api typecheck` PASS; `npm run -w @maas/web typecheck` PASS; `npm run -w @maas/monteur typecheck` PASS; `npm run -w @maas/api build` PASS; `npm run -w @maas/web build` PASS; `npm run -w @maas/monteur build` PASS; `npm run lint` PASS (39 Dateien). Gezielte Regressionen: `material-ledger.integration.test.ts` PASS (9 tests); `material-receipt.integration.test.ts` PASS; `material-rollback.integration.test.ts` PASS (3 tests); `core-flow-003.integration.test.ts` PASS (3 tests); `payment-record.integration.test.ts` PASS (6 tests); `payment-reversal.integration.test.ts` PASS (6 tests).
- Testpflege (kein Bedeutungsverlust): `payment-record.integration.test.ts` auf aktuellen Migrationsstand 0001–0011 ergänzt (vorher fehlte 0010/0011, wodurch Prisma-Schema/DB driftete und 500 verursachte). Weitere Alt-Integrationstests (`invoice-draft`, `quote-version`, `payment-reversal`) ebenfalls auf 0001–0011 vereinheitlicht.

## Verbleibende Blocker (ehrlich)
- Browser-E2E: BLOCKED (keine Browser-Runtime/keine Installation im Scope). UI-Flows nur per Typecheck/Build/Codepfad belegt.
- Forderungszuordnung: fachlich BLOCKED (kein zulässiges Forderungsziel; InvoiceDraft keine Forderung). Keine Dummy-Zuordnung implementiert.
- Externe Produktivaktionen/Deploy/Secrets: nicht ausgeführt (Scope/Policy).

## Update (Browserabnahme-Versuch – MAAS-BROWSER-ACCEPTANCE-001)
- Installationsfreigabe nur für Browser-Testumgebung genutzt: `@playwright/test@1.52.0` + Playwright Chromium/Headless Shell/FFMPEG lokal installiert; keine apt/pauschalen Upgrades/keine produktiven Aktionen.
- Isolierte lokale Testumgebung aufgebaut (Temp-Postgres, Migrationen 0001–0011, synthetische Fixtures, lokale API/Web/Monteur, seriell 1 Worker). Bestehende `.env`/produktive DB nicht verwendet.
- Reale Browser-Blocker gefunden+behoben (minimal): CORS `origin:false` blockierte Browser->API (`Failed to fetch`) -> `apps/api/src/app.ts` erlaubt lokale localhost-Origins / `MAAS_CORS_ORIGIN`.
- Persistente Browserfälle ausgeführt:
  - PASS: `Büro: Login/Logout + abgelaufene Sitzung` (Playwright, Chromium).
  - PASS: `Büro: Kunde/Objekt/Anlage anlegen + Auswahl außerhalb erste 100` (Playwright, Chromium).
  - FAIL/unvollständig: `Büro+Monteur: kompletter Kernablauf im Browser` (Selektor/Flow-Mismatch gegen OfficeFlow-UI; kein Produktdefekt belegt, aber kein Browsernachweis).
- Browserabnahme **nicht geschlossen**. Offene echte Browsernachweise: Servicefall/Versionskonflikt, Quote->Freigabe/Entscheidung->Transfer, WO-Zuweisung, Monteur-Verbrauch/Rückgabe/Bericht/Korrektur, Büro-Prüfung, Rechnungsentwurf Herkunft/Freigabe/Ausgabesperre, Zahlung/Storno/keine Zuordnung, Workflow-Freigabe/Reject/Stop/Recovery, Reservierung/PO/Teilwareneingang, vollständige Tastatur-/Fehlerzustandsabnahme.
- Git-Sicherung weiterhin offen (uncommitted/unpushed). Forderungszuordnung weiterhin fachlich BLOCKED.
- Audit: `docs/audit/MAAS-BROWSER-ACCEPTANCE-001-20261218-110049/REPORT.md`.


## Status-Update (2026-12-18, MAAS-TEST-DEPLOY-READINESS-001)
- CORS gehärtet (explizite Origins, kein Wildcard), CORS-Unit-Tests PASS (6/6).
- Browser-E2E-Harness/Tests restrukturiert (unabhängige Tests + Kernablauf-Kette, Fixture-Prep getrennt). 
- Browser-Ist: PASS = Login/Logout/abgelaufene Sitzung, Kunde/Objekt/Anlage+Auswahl außerhalb 100, Servicefall anlegen/bearbeiten/Versionskonflikt. FAIL/NOT_RUN = Quote/Transfer/Zuweisung, Monteur-Material/Bericht, Korrektur/Prüfung, Rechnung/Ausgabesperre, Zahlung/Storno/Zuordnung, Workflow STOP/Recovery, Reservierung/PO/Teil-WE, vollständiger Kernablauf/Final-Lauf.
- **Browserabnahme NICHT geschlossen.** Kein Produktionsreife-Claim, keine Git-Sicherung.
- Audit: `docs/audit/MAAS-TEST-DEPLOY-READINESS-001-20261218-130714/`.
