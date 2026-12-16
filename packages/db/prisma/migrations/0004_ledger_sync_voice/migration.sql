CREATE TABLE "LedgerEntry" (
 "id" TEXT PRIMARY KEY, "sourceKey" TEXT NOT NULL UNIQUE,
 "bookedAt" TIMESTAMP(3) NOT NULL, "period" TEXT NOT NULL, "memo" TEXT NOT NULL,
 "actorId" TEXT NOT NULL, "createdTx" BIGINT NOT NULL DEFAULT txid_current(),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "LedgerEntry_period_idx" ON "LedgerEntry"("period");
CREATE TABLE "LedgerLine" (
 "id" TEXT PRIMARY KEY, "entryId" TEXT NOT NULL REFERENCES "LedgerEntry"("id"),
 "account" TEXT NOT NULL, "cents" INTEGER NOT NULL CHECK ("cents" <> 0)
);
CREATE INDEX "LedgerLine_account_idx" ON "LedgerLine"("account");
CREATE TABLE "LedgerPeriod" ("period" TEXT PRIMARY KEY,"closedAt" TIMESTAMP(3) NOT NULL,"closedBy" TEXT NOT NULL);
CREATE TABLE "SyncReceipt" (
 "id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL,"clientId" TEXT NOT NULL,"hash" TEXT NOT NULL,
 "result" JSONB NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("userId","clientId")
);
CREATE TABLE "VoiceEvent" ("id" TEXT PRIMARY KEY,"key" TEXT NOT NULL UNIQUE,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE FUNCTION maas_immutable_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Ledger entries and lines are immutable'; END $$;
CREATE TRIGGER ledger_entry_immutable BEFORE UPDATE OR DELETE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION maas_immutable_ledger();
CREATE TRIGGER ledger_line_immutable BEFORE UPDATE OR DELETE ON "LedgerLine" FOR EACH ROW EXECUTE FUNCTION maas_immutable_ledger();
CREATE FUNCTION maas_line_same_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "LedgerEntry" WHERE id=NEW."entryId" AND "createdTx"=txid_current()) THEN
   RAISE EXCEPTION 'Cannot append lines to an existing entry';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ledger_line_transaction BEFORE INSERT ON "LedgerLine" FOR EACH ROW EXECUTE FUNCTION maas_line_same_transaction();
CREATE FUNCTION maas_balanced_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n BIGINT; balance BIGINT;
BEGIN
 SELECT count(*),coalesce(sum(cents),0) INTO n,balance FROM "LedgerLine" WHERE "entryId"=NEW.id;
 IF n<2 OR balance<>0 THEN RAISE EXCEPTION 'Unbalanced ledger entry'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER ledger_balance AFTER INSERT ON "LedgerEntry" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION maas_balanced_entry();
CREATE FUNCTION maas_ledger_period_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(786421);
 IF NEW.period <> to_char(NEW."bookedAt",'YYYY-MM') OR EXISTS (SELECT 1 FROM "LedgerPeriod" WHERE period=NEW.period) THEN
   RAISE EXCEPTION 'Invalid or closed accounting period';
 END IF;
 NEW."createdTx" := txid_current();
 RETURN NEW;
END $$;
CREATE TRIGGER ledger_period_guard BEFORE INSERT ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION maas_ledger_period_guard();
CREATE FUNCTION maas_period_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Closed periods are immutable'; END $$;
CREATE TRIGGER ledger_period_immutable BEFORE UPDATE OR DELETE ON "LedgerPeriod" FOR EACH ROW EXECUTE FUNCTION maas_period_immutable();
CREATE TABLE "InvoiceArtifact" ("invoiceId" TEXT PRIMARY KEY,"xml" TEXT NOT NULL,"sha256" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TRIGGER invoice_artifact_immutable BEFORE UPDATE OR DELETE ON "InvoiceArtifact" FOR EACH ROW EXECUTE FUNCTION maas_immutable_ledger();
