# NEXT ACTIONS (tatsächlich verbleibend)

1. Quotes-UI: Buttons für "Version freigeben", "Entscheidung dokumentieren" (Datum/Referenz), "In Auftrag übernehmen" (nur akzeptierte Version, Idempotenz-Key sichtbar/automatisch) + Versionsliste.
2. Etappe 2: additive Rechnungstabelle (draft/internal-approved/issued-blocked), Positionsherkunft (WO/Report-Revision/Quote-Version), exakte Cents-Summen wie Quote, Ausgabesperre bis Pflichtangaben belegt.
3. Etappe 3: `MaterialMovement` Ledger (IN/OUT/RETURN/RESERVE/RELEASE) mit DB-Constraints/Transaktionen; keine direkte Bestandsüberschreibung.
4. Browser-E2E nach Bereitstellung einer Runtime anhand vorbereitetem Plan ausführen.
5. Vollständige serielle Regression (alle integration tests) bei ausreichendem RAM.
