-- Additive: internal invoice drafts (no issuance) + manual payment records/allocations.
DO $$ BEGIN CREATE TYPE "InvoiceDraftStatus" AS ENUM ('DRAFT','INTERNALLY_APPROVED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "InvoiceLineSourceType" AS ENUM ('MANUAL','WORK_ORDER','REPORT_REVISION','QUOTE_VERSION'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PaymentRecordStatus" AS ENUM ('RECORDED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PaymentAllocationType" AS ENUM ('ALLOCATION','CORRECTION'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "InvoiceDraft" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "propertyId" TEXT,
  "serviceCaseId" TEXT,
  "workOrderId" TEXT,
  "quoteVersionId" TEXT,
  "sourceReportRevisionId" TEXT,
  "status" "InvoiceDraftStatus" NOT NULL DEFAULT 'DRAFT',
  "currency" TEXT NOT NULL DEFAULT 'EUR',
  "title" TEXT,
  "notes" TEXT,
  "netTotalCents" INTEGER NOT NULL DEFAULT 0,
  "taxTotalCents" INTEGER NOT NULL DEFAULT 0,
  "grossTotalCents" INTEGER NOT NULL DEFAULT 0,
  "taxBreakdown" JSONB,
  "issueBlockedReason" TEXT DEFAULT 'Ausgabe gesperrt: erforderliche fachliche/rechtliche Pflichtangaben und Freigabe nicht belegt.',
  "issuedAt" TIMESTAMP(3),
  "createdById" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvoiceDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InvoiceDraftLine" (
  "id" TEXT NOT NULL,
  "invoiceDraftId" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "sourceType" "InvoiceLineSourceType" NOT NULL DEFAULT 'MANUAL',
  "sourceId" TEXT,
  "sourceReference" TEXT,
  "description" TEXT NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL,
  "unit" TEXT NOT NULL,
  "unitPriceCents" INTEGER NOT NULL,
  "taxRatePercent" DECIMAL(5,2) NOT NULL,
  "lineNetCents" INTEGER NOT NULL,
  "lineTaxCents" INTEGER NOT NULL,
  "lineGrossCents" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvoiceDraftLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PaymentRecord" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'EUR',
  "receivedAt" TIMESTAMP(3) NOT NULL,
  "method" TEXT,
  "reference" TEXT,
  "note" TEXT,
  "status" "PaymentRecordStatus" NOT NULL DEFAULT 'RECORDED',
  "createdById" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentRecord_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PaymentAllocation" (
  "id" TEXT NOT NULL,
  "paymentRecordId" TEXT NOT NULL,
  "invoiceDraftId" TEXT,
  "type" "PaymentAllocationType" NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "note" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InvoiceDraft_idempotencyKey_key" ON "InvoiceDraft"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "InvoiceDraft_customerId_createdAt_idx" ON "InvoiceDraft"("customerId","createdAt");
CREATE INDEX IF NOT EXISTS "InvoiceDraftLine_invoiceDraftId_sortOrder_idx" ON "InvoiceDraftLine"("invoiceDraftId","sortOrder");
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentRecord_idempotencyKey_key" ON "PaymentRecord"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "PaymentRecord_customerId_receivedAt_idx" ON "PaymentRecord"("customerId","receivedAt");
CREATE INDEX IF NOT EXISTS "PaymentAllocation_paymentRecordId_createdAt_idx" ON "PaymentAllocation"("paymentRecordId","createdAt");
CREATE INDEX IF NOT EXISTS "PaymentAllocation_invoiceDraftId_createdAt_idx" ON "PaymentAllocation"("invoiceDraftId","createdAt");

DO $$ BEGIN ALTER TABLE "InvoiceDraft" ADD CONSTRAINT "InvoiceDraft_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "InvoiceDraft" ADD CONSTRAINT "InvoiceDraft_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "InvoiceDraft" ADD CONSTRAINT "InvoiceDraft_serviceCaseId_fkey" FOREIGN KEY ("serviceCaseId") REFERENCES "ServiceCase"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "InvoiceDraft" ADD CONSTRAINT "InvoiceDraft_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "InvoiceDraft" ADD CONSTRAINT "InvoiceDraft_quoteVersionId_fkey" FOREIGN KEY ("quoteVersionId") REFERENCES "QuoteVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "InvoiceDraft" ADD CONSTRAINT "InvoiceDraft_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "InvoiceDraftLine" ADD CONSTRAINT "InvoiceDraftLine_invoiceDraftId_fkey" FOREIGN KEY ("invoiceDraftId") REFERENCES "InvoiceDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PaymentRecord" ADD CONSTRAINT "PaymentRecord_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PaymentRecord" ADD CONSTRAINT "PaymentRecord_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentRecordId_fkey" FOREIGN KEY ("paymentRecordId") REFERENCES "PaymentRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_invoiceDraftId_fkey" FOREIGN KEY ("invoiceDraftId") REFERENCES "InvoiceDraft"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
