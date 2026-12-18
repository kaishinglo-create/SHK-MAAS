-- MAAS-CORE-FLOW-002: workflow start idempotency (additive)
ALTER TABLE "WorkflowInstance" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "inputHash" TEXT;

-- NULLS are distinct in Postgres unique indexes, so starts without a key remain possible.
CREATE UNIQUE INDEX "WorkflowInstance_definitionId_idempotencyKey_key"
  ON "WorkflowInstance"("definitionId", "idempotencyKey");

CREATE INDEX "WorkflowInstance_idempotencyKey_idx" ON "WorkflowInstance"("idempotencyKey");
