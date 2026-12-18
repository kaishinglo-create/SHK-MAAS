-- Additive: work order field report (draft/submit) for Monteur feedback flow.
DO $$ BEGIN
  CREATE TYPE "WorkOrderReportStatus" AS ENUM ('DRAFT', 'SUBMITTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "WorkOrderReport" (
  "id" TEXT NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "status" "WorkOrderReportStatus" NOT NULL DEFAULT 'DRAFT',
  "workDone" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "durationMinutes" INTEGER,
  "openIssues" TEXT,
  "submittedAt" TIMESTAMP(3),
  "submittedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkOrderReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "WorkOrderReport_workOrderId_key" ON "WorkOrderReport"("workOrderId");

DO $$ BEGIN
  ALTER TABLE "WorkOrderReport" ADD CONSTRAINT "WorkOrderReport_workOrderId_fkey"
    FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WorkOrderReport" ADD CONSTRAINT "WorkOrderReport_submittedByUserId_fkey"
    FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
