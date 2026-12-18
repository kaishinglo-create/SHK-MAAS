-- Additive: reference for correction counter-entries (immutable history).
ALTER TABLE "PaymentAllocation" ADD COLUMN IF NOT EXISTS "correctsAllocationId" TEXT;
CREATE INDEX IF NOT EXISTS "PaymentAllocation_correctsAllocationId_idx" ON "PaymentAllocation"("correctsAllocationId");
DO $$ BEGIN
  ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_correctsAllocationId_fkey"
    FOREIGN KEY ("correctsAllocationId") REFERENCES "PaymentAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
