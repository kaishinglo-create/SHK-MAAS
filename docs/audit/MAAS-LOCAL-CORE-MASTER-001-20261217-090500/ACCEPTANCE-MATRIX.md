# ACCEPTANCE MATRIX

| Anforderung | Code/Nachweis | Test | Ergebnis |
|---|---|---|---|
| Quote Draft CRUD + Kalkulation serverseitig | packages/db 0006, apps/api /quotes, apps/web Quotes.tsx | apps/api/src/quotes.integration.test.ts | PASS (5/5) |
| Client-Summen nicht übernommen / ungültige Werte abgelehnt | quoteWriteSchema ohne totals; calcQuoteLines | quotes.integration.test.ts | PASS |
| Artikeländerung ändert Entwurf nicht | QuoteLine Snapshot-Felder | quotes.integration.test.ts | PASS |
| Etappe 1: eingefrorene Version + interne Freigabe | 0007 QuoteVersion/Line, POST /quotes/:id/approve | quote-version.integration.test.ts | PASS |
| Etappe 1 UI-Verbindung (Freigabe/Entscheidung/Übernahme/Versionen) | apps/web/src/pages/Quotes.tsx | web typecheck/build PASS; Browserlauf | IMPLEMENTED / Browser BLOCKED |
| Etappe 2: Rechnungsentwurf (intern, keine Ausgabe) | 0008 + /invoice-drafts CRUD + /approve-internal, Herkunftsrefs, server calc/overflow, idempotent/atomic/versioned | invoice-draft.integration.test.ts PASS (7/7); MIG8_OK; 0008-Upgrade auf 0007-Repräsentativdaten OK | IMPLEMENTED/VERIFIED (API/DB) |
| Etappe 2: Zahlungserfassung (manuell) | 0008 + GET/POST /payment-records + Payments UI | payment-record.integration.test.ts PASS (6/6); web typecheck/build PASS | IMPLEMENTED/VERIFIED |
| Etappe 2: Eingangskorrektur (Storno unzugeordneter Eingang) | 0010 additive + POST /payment-records/:id/reverse (vollständiger Gegeneintrag, Original unverändert, serverseitig abgeleitet, DB-Unique+FOR UPDATE, Idempotenz/Konflikt) + UI Original/Storno/Saldo | payment-reversal.integration.test.ts PASS (6/6); api typecheck+build PASS; web typecheck/build PASS | IMPLEMENTED/VERIFIED |
| Etappe 2: Forderungszuordnung/Korrektur einer Zuordnung | /payment-records/:id/allocations Guard | payment-record.integration.test.ts belegt Blockade | BLOCKED (kein zulässiges Forderungsziel; InvoiceDraft keine Forderung; keine Dummy-Forderung) |
| Etappe 2: Büro-UI Entwurf/Freigabe | InvoiceDrafts.tsx + Route/Nav | web typecheck/build PASS; Browserlauf BLOCKED | IMPLEMENTED (Browser BLOCKED) |
| Etappe 3: Material-Ledger/Reservierung/Bestellung/Wareneingang | 0011 + /materials/stock,/material-reservations,/material-movements,/purchase-orders,/purchase-orders/:id/receipts + Materials UI | material-ledger.integration.test.ts PASS (7/7); material-receipt.integration.test.ts PASS (1/1); fresh+upgrade migration smoke PASS; api/web typecheck+build+lint PASS | IMPLEMENTED/VERIFIED (Kern). Offen: Fault-Injection-Test, separater Monteur-UI-Flow, Browser-E2E BLOCKED |
| Änderung nach Freigabe = neue Fassung, keine Überschreibung | neue versionNo, alte Version bleibt | quote-version.integration.test.ts | PASS |
| Externe Entscheidung nur dokumentiert (Datum+Referenz) | POST /versions/:versionId/decision | quote-version.integration.test.ts | PASS |
| Kontrollierte Übernahme ACCEPTED_DOCUMENTED -> WorkOrder, keine Duplikate | POST /versions/:versionId/transfer, transferredWorkOrderId unique + tx | quote-version.integration.test.ts | PASS |
| Bestehende Freigaben nicht umgangen (Workflow) | Workflow-Start/Approve separat/unverändert | bestehende workflow/core-flow/recovery tests (früher) | NOT RERUN in diesem Lauf |
| Etappe 2 Rechnungsentwürfe | — | — | NOT IMPLEMENTED |
| Etappe 3 Materialbewegungen/Reservierung/Bestellentwurf | — | — | NOT IMPLEMENTED |
| Etappe 4 Browser-E2E | — | — | BLOCKED (keine Runtime) |
| Etappe 5 Backup/Restore praktisch | pg_dump/pg_restore synthetisch | manuell auf Temp-DB | PASS (Counts identisch) |
| Lint/Typecheck/Build | shared/api/web | npm run lint, typecheck/build | PASS |
