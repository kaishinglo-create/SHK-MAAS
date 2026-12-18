-- Additive: frozen quote versions, internal approval, documented external decision, controlled transfer.
DO $$ BEGIN
  CREATE TYPE "QuoteVersionStatus" AS ENUM ('INTERNALLY_APPROVED', 'ACCEPTED_DOCUMENTED', 'REJECTED_DOCUMENTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "currentVersionNo" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "QuoteVersion" (
  "id" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "versionNo" INTEGER NOT NULL,
  "status" "QuoteVersionStatus" NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'EUR',
  "title" TEXT,
  "notes" TEXT,
  "customerId" TEXT NOT NULL,
  "propertyId" TEXT,
  "serviceCaseId" TEXT,
  "netTotalCents" INTEGER NOT NULL,
  "taxTotalCents" INTEGER NOT NULL,
  "grossTotalCents" INTEGER NOT NULL,
  "taxBreakdown" JSONB,
  "snapshotHash" TEXT NOT NULL,
  "createdById" TEXT,
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "decisionById" TEXT,
  "decisionAt" TIMESTAMP(3),
  "decisionDate" TIMESTAMP(3),
  "decisionReference" TEXT,
  "decisionNote" TEXT,
  "transferredWorkOrderId" TEXT,
  "transferredAt" TIMESTAMP(3),
  "transferredById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuoteVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuoteVersionLine" (
  "id" TEXT NOT NULL,
  "quoteVersionId" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL,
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
  CONSTRAINT "QuoteVersionLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "QuoteVersion_quoteId_versionNo_key" ON "QuoteVersion"("quoteId", "versionNo");
CREATE UNIQUE INDEX IF NOT EXISTS "QuoteVersion_transferredWorkOrderId_key" ON "QuoteVersion"("transferredWorkOrderId");
CREATE INDEX IF NOT EXISTS "QuoteVersion_quoteId_createdAt_idx" ON "QuoteVersion"("quoteId", "createdAt");
CREATE INDEX IF NOT EXISTS "QuoteVersionLine_quoteVersionId_sortOrder_idx" ON "QuoteVersionLine"("quoteVersionId", "sortOrder");

DO $$ BEGIN ALTER TABLE "QuoteVersion" ADD CONSTRAINT "QuoteVersion_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "QuoteVersion" ADD CONSTRAINT "QuoteVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "QuoteVersion" ADD CONSTRAINT "QuoteVersion_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "QuoteVersion" ADD CONSTRAINT "QuoteVersion_decisionById_fkey" FOREIGN KEY ("decisionById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "QuoteVersion" ADD CONSTRAINT "QuoteVersion_transferredWorkOrderId_fkey" FOREIGN KEY ("transferredWorkOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "QuoteVersionLine" ADD CONSTRAINT "QuoteVersionLine_quoteVersionId_fkey" FOREIGN KEY ("quoteVersionId") REFERENCES "QuoteVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
