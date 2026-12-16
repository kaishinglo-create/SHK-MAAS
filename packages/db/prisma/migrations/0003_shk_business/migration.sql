CREATE TABLE "BusinessRecord" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "kind" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'DRAFT' CHECK ("status" IN ('DRAFT','APPROVED','PAID','CANCELLED')),
 "payload" JSONB NOT NULL,
 "customerId" TEXT REFERENCES "Customer"("id") ON DELETE RESTRICT,
 "assetId" TEXT REFERENCES "Asset"("id") ON DELETE RESTRICT,
 "workOrderId" TEXT REFERENCES "WorkOrder"("id") ON DELETE RESTRICT,
 "projectId" TEXT REFERENCES "BusinessRecord"("id") ON DELETE RESTRICT,
 "revision" INTEGER NOT NULL DEFAULT 1,
 "createdBy" TEXT NOT NULL,
 "approvedBy" TEXT,
 "approvedAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "BusinessRecord_kind_status_idx" ON "BusinessRecord"("kind","status");
CREATE INDEX "BusinessRecord_projectId_idx" ON "BusinessRecord"("projectId");
CREATE INDEX "BusinessRecord_customerId_idx" ON "BusinessRecord"("customerId");
