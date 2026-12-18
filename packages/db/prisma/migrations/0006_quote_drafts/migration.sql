-- Additive: quote drafts (internal only) with lines and server-calculated totals.
DO $$ BEGIN
  CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "QuoteLineType" AS ENUM ('LABOR', 'MATERIAL', 'FREETEXT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "Quote" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "propertyId" TEXT,
  "serviceCaseId" TEXT,
  "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
  "currency" TEXT NOT NULL DEFAULT 'EUR',
  "title" TEXT,
  "notes" TEXT,
  "netTotalCents" INTEGER NOT NULL DEFAULT 0,
  "taxTotalCents" INTEGER NOT NULL DEFAULT 0,
  "grossTotalCents" INTEGER NOT NULL DEFAULT 0,
  "taxBreakdown" JSONB,
  "createdById" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuoteLine" (
  "id" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "type" "QuoteLineType" NOT NULL,
  "description" TEXT NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL,
  "unit" TEXT NOT NULL,
  "unitPriceCents" INTEGER NOT NULL,
  "taxRatePercent" DECIMAL(5,2) NOT NULL,
  "materialId" TEXT,
  "lineNetCents" INTEGER NOT NULL,
  "lineTaxCents" INTEGER NOT NULL,
  "lineGrossCents" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuoteLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Quote_customerId_createdAt_idx" ON "Quote"("customerId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "Quote_idempotencyKey_key" ON "Quote"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "QuoteLine_quoteId_sortOrder_idx" ON "QuoteLine"("quoteId", "sortOrder");

DO $$ BEGIN
  ALTER TABLE "Quote" ADD CONSTRAINT "Quote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Quote" ADD CONSTRAINT "Quote_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Quote" ADD CONSTRAINT "Quote_serviceCaseId_fkey" FOREIGN KEY ("serviceCaseId") REFERENCES "ServiceCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Quote" ADD CONSTRAINT "Quote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "QuoteLine" ADD CONSTRAINT "QuoteLine_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "QuoteLine" ADD CONSTRAINT "QuoteLine_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
