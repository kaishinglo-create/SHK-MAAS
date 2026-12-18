-- Additive: immutable reversal entry for recorded payment receipts (no amount mutation on original).
DO $$ BEGIN CREATE TYPE "PaymentRecordKind" AS ENUM ('ORIGINAL','REVERSAL'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "PaymentRecord" ADD COLUMN IF NOT EXISTS "kind" "PaymentRecordKind" NOT NULL DEFAULT 'ORIGINAL';
ALTER TABLE "PaymentRecord" ADD COLUMN IF NOT EXISTS "correctsPaymentRecordId" TEXT;
ALTER TABLE "PaymentRecord" ADD COLUMN IF NOT EXISTS "correctionReason" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentRecord_correctsPaymentRecordId_key" ON "PaymentRecord"("correctsPaymentRecordId");
CREATE INDEX IF NOT EXISTS "PaymentRecord_correctsPaymentRecordId_idx" ON "PaymentRecord"("correctsPaymentRecordId");
DO $$ BEGIN
  ALTER TABLE "PaymentRecord" ADD CONSTRAINT "PaymentRecord_correctsPaymentRecordId_fkey"
    FOREIGN KEY ("correctsPaymentRecordId") REFERENCES "PaymentRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
