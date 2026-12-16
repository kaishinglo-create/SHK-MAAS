-- MAAS-03.01/03.02 workflow + job engine

CREATE TYPE "WorkflowStatus" AS ENUM ('DRAFT','READY','RUNNING','WAITING_APPROVAL','COMPLETED','FAILED','CANCELLED');
CREATE TYPE "WorkflowStepStatus" AS ENUM ('PENDING','RUNNING','WAITING_APPROVAL','COMPLETED','FAILED','CANCELLED','SKIPPED');
CREATE TYPE "JobStatus" AS ENUM ('QUEUED','LEASED','RUNNING','SUCCEEDED','FAILED','DEAD_LETTER','CANCELLED','TIMED_OUT');
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING','APPROVED','REJECTED','EXPIRED','REVOKED');

CREATE TABLE "WorkflowDefinition" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "key" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "WorkflowVersion" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "definitionId" TEXT NOT NULL REFERENCES "WorkflowDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "version" INTEGER NOT NULL,
  "spec" JSONB NOT NULL,
  "checksum" TEXT NOT NULL,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("definitionId","version")
);

CREATE TABLE "WorkflowInstance" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "definitionId" TEXT NOT NULL REFERENCES "WorkflowDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "versionId" TEXT NOT NULL REFERENCES "WorkflowVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "status" "WorkflowStatus" NOT NULL DEFAULT 'READY',
  "businessKey" TEXT,
  "input" JSONB,
  "output" JSONB,
  "context" JSONB,
  "currentStep" TEXT,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "failedReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WorkflowInstance_status_idx" ON "WorkflowInstance"("status");
CREATE INDEX "WorkflowInstance_businessKey_idx" ON "WorkflowInstance"("businessKey");

CREATE TABLE "WorkflowStep" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "instanceId" TEXT NOT NULL REFERENCES "WorkflowInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "stepKey" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" "WorkflowStepStatus" NOT NULL DEFAULT 'PENDING',
  "dependsOn" JSONB,
  "input" JSONB,
  "output" JSONB,
  "error" TEXT,
  "attempt" INTEGER NOT NULL DEFAULT 0,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("instanceId","stepKey")
);
CREATE INDEX "WorkflowStep_instanceId_status_idx" ON "WorkflowStep"("instanceId","status");

CREATE TABLE "WorkflowEvent" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "instanceId" TEXT NOT NULL REFERENCES "WorkflowInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "type" TEXT NOT NULL,
  "stepKey" TEXT,
  "payload" JSONB,
  "actorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WorkflowEvent_instanceId_createdAt_idx" ON "WorkflowEvent"("instanceId","createdAt");

CREATE TABLE "ApprovalRequest" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "instanceId" TEXT REFERENCES "WorkflowInstance"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "stepKey" TEXT,
  "action" TEXT NOT NULL,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "requestedBy" TEXT,
  "decidedBy" TEXT,
  "reason" TEXT,
  "payload" JSONB,
  "expiresAt" TIMESTAMP(3),
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ApprovalRequest_status_idx" ON "ApprovalRequest"("status");

CREATE TABLE "JobDefinition" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "key" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "handler" TEXT NOT NULL,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "timeoutMs" INTEGER NOT NULL DEFAULT 30000,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "JobExecution" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "definitionId" TEXT REFERENCES "JobDefinition"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "queue" TEXT NOT NULL DEFAULT 'default',
  "jobType" TEXT NOT NULL,
  "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
  "payload" JSONB,
  "result" JSONB,
  "error" TEXT,
  "attempt" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "idempotencyKey" TEXT UNIQUE,
  "workerId" TEXT,
  "leaseToken" TEXT,
  "leasedUntil" TIMESTAMP(3),
  "heartbeatAt" TIMESTAMP(3),
  "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "timeoutMs" INTEGER NOT NULL DEFAULT 30000,
  "workflowInstanceId" TEXT REFERENCES "WorkflowInstance"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "stepKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "JobExecution_status_runAfter_idx" ON "JobExecution"("status","runAfter");
CREATE INDEX "JobExecution_queue_status_idx" ON "JobExecution"("queue","status");
CREATE INDEX "JobExecution_workerId_status_idx" ON "JobExecution"("workerId","status");

CREATE TABLE "DeadLetterJob" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "jobExecutionId" TEXT NOT NULL,
  "queue" TEXT NOT NULL,
  "jobType" TEXT NOT NULL,
  "payload" JSONB,
  "error" TEXT,
  "attempts" INTEGER NOT NULL,
  "failedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "SystemSetting" (
  "key" TEXT PRIMARY KEY,
  "value" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
