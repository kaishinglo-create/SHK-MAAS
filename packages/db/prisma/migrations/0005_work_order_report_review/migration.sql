-- Additive: office review + correction revisions for work order reports.
DO $$ BEGIN
  CREATE TYPE "WorkOrderReportReviewStatus" AS ENUM ('NONE', 'PENDING_OFFICE_REVIEW', 'CORRECTION_REQUESTED', 'INTERNALLY_REVIEWED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "WorkOrderReport" ADD COLUMN IF NOT EXISTS "reviewStatus" "WorkOrderReportReviewStatus" NOT NULL DEFAULT 'NONE';
ALTER TABLE "WorkOrderReport" ADD COLUMN IF NOT EXISTS "reviewReason" TEXT;
ALTER TABLE "WorkOrderReport" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);
ALTER TABLE "WorkOrderReport" ADD COLUMN IF NOT EXISTS "reviewedByUserId" TEXT;
ALTER TABLE "WorkOrderReport" ADD COLUMN IF NOT EXISTS "currentRevisionNo" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS "WorkOrderReportRevision" (
  "id" TEXT NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "revisionNo" INTEGER NOT NULL,
  "status" "WorkOrderReportStatus" NOT NULL,
  "workDone" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "durationMinutes" INTEGER,
  "openIssues" TEXT,
  "submittedAt" TIMESTAMP(3),
  "submittedByUserId" TEXT,
  "reviewStatus" "WorkOrderReportReviewStatus" NOT NULL DEFAULT 'NONE',
  "reviewReason" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkOrderReportRevision_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "WorkOrderReportRevision_reportId_revisionNo_key" ON "WorkOrderReportRevision"("reportId", "revisionNo");
CREATE INDEX IF NOT EXISTS "WorkOrderReportRevision_workOrderId_revisionNo_idx" ON "WorkOrderReportRevision"("workOrderId", "revisionNo");

DO $$ BEGIN
  ALTER TABLE "WorkOrderReportRevision" ADD CONSTRAINT "WorkOrderReportRevision_workOrderId_fkey"
    FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WorkOrderReportRevision" ADD CONSTRAINT "WorkOrderReportRevision_reportId_fkey"
    FOREIGN KEY ("reportId") REFERENCES "WorkOrderReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WorkOrderReportRevision" ADD CONSTRAINT "WorkOrderReportRevision_submittedByUserId_fkey"
    FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WorkOrderReportRevision" ADD CONSTRAINT "WorkOrderReportRevision_reviewedByUserId_fkey"
    FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WorkOrderReport" ADD CONSTRAINT "WorkOrderReport_reviewedByUserId_fkey"
    FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Preserve existing submitted/draft reports as revision 1 (idempotent).
INSERT INTO "WorkOrderReportRevision" (
  "id","workOrderId","reportId","revisionNo","status","workDone","startedAt","endedAt","durationMinutes","openIssues","submittedAt","submittedByUserId","reviewStatus","reviewReason","reviewedAt","reviewedByUserId","createdAt","updatedAt"
)
SELECT
  md5(r."id" || ':rev1'),
  r."workOrderId",
  r."id",
  1,
  r."status",
  r."workDone",
  r."startedAt",
  r."endedAt",
  r."durationMinutes",
  r."openIssues",
  r."submittedAt",
  r."submittedByUserId",
  CASE WHEN r."status" = 'SUBMITTED' THEN 'PENDING_OFFICE_REVIEW'::"WorkOrderReportReviewStatus" ELSE 'NONE'::"WorkOrderReportReviewStatus" END,
  NULL,
  NULL,
  NULL,
  r."createdAt",
  r."updatedAt"
FROM "WorkOrderReport" r
WHERE NOT EXISTS (
  SELECT 1 FROM "WorkOrderReportRevision" rr WHERE rr."reportId" = r."id" AND rr."revisionNo" = 1
);

-- Map existing container status to review status (preserve meaning; submitted => awaiting office review).
UPDATE "WorkOrderReport"
SET "reviewStatus" = CASE
  WHEN "status" = 'SUBMITTED' THEN 'PENDING_OFFICE_REVIEW'::"WorkOrderReportReviewStatus"
  ELSE 'NONE'::"WorkOrderReportReviewStatus"
END
WHERE "reviewStatus" = 'NONE';
