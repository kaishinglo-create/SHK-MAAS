-- MAAS Office AI initial schema (Sprint 2)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE "UserStatus" AS ENUM ('ACTIVE','DISABLED');
CREATE TYPE "DeviceStatus" AS ENUM ('PENDING','ACTIVE','REVOKED');
CREATE TYPE "ServiceCasePriority" AS ENUM ('LOW','NORMAL','HIGH','EMERGENCY');
CREATE TYPE "ServiceCaseSource" AS ENUM ('PHONE','EMAIL','MANUAL','WHATSAPP','PORTAL');
CREATE TYPE "ServiceCaseStatus" AS ENUM ('OPEN','IN_PROGRESS','DONE','CANCELLED');
CREATE TYPE "WorkOrderStatus" AS ENUM ('PLANNED','IN_PROGRESS','DONE','CANCELLED');
CREATE TYPE "AppointmentStatus" AS ENUM ('PROPOSED','CONFIRMED','CANCELLED');
CREATE TYPE "CallDirection" AS ENUM ('INBOUND','OUTBOUND');

CREATE TABLE "Role" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" TEXT NOT NULL UNIQUE,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "User" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "email" TEXT NOT NULL UNIQUE,
  "displayName" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  "roleId" TEXT NOT NULL REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Device" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" TEXT NOT NULL,
  "deviceType" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL UNIQUE,
  "status" "DeviceStatus" NOT NULL DEFAULT 'PENDING',
  "enrolledBy" TEXT,
  "lastSeenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Customer" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "companyName" TEXT,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "street" TEXT,
  "zip" TEXT,
  "city" TEXT,
  "country" TEXT DEFAULT 'DE',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Property" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "street" TEXT NOT NULL,
  "zip" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "country" TEXT NOT NULL DEFAULT 'DE',
  "accessNotes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Manufacturer" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" TEXT NOT NULL UNIQUE,
  "website" TEXT,
  "supportPhone" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Supplier" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" TEXT NOT NULL UNIQUE,
  "email" TEXT,
  "phone" TEXT,
  "website" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Asset" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "propertyId" TEXT NOT NULL REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "manufacturerId" TEXT REFERENCES "Manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "type" TEXT NOT NULL,
  "model" TEXT,
  "serialNumber" TEXT,
  "installationYear" INTEGER,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "ServiceCase" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "propertyId" TEXT REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "assetId" TEXT REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "priority" "ServiceCasePriority" NOT NULL DEFAULT 'NORMAL',
  "source" "ServiceCaseSource" NOT NULL DEFAULT 'MANUAL',
  "status" "ServiceCaseStatus" NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "WorkOrder" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "serviceCaseId" TEXT NOT NULL REFERENCES "ServiceCase"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "assignedUserId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "status" "WorkOrderStatus" NOT NULL DEFAULT 'PLANNED',
  "summary" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Appointment" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "workOrderId" TEXT NOT NULL REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "startAt" TIMESTAMP(3) NOT NULL,
  "endAt" TIMESTAMP(3) NOT NULL,
  "status" "AppointmentStatus" NOT NULL DEFAULT 'PROPOSED',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Material" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "sku" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "supplierId" TEXT REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "manufacturerId" TEXT REFERENCES "Manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "purchasePriceCents" INTEGER,
  "salePriceCents" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "CallRecord" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "externalCallId" TEXT,
  "direction" "CallDirection" NOT NULL DEFAULT 'INBOUND',
  "fromNumber" TEXT NOT NULL,
  "toNumber" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  "customerId" TEXT REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "serviceCaseId" TEXT REFERENCES "ServiceCase"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "recordingEnabled" BOOLEAN NOT NULL DEFAULT false,
  "transcript" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "CallSummary" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "callRecordId" TEXT NOT NULL UNIQUE REFERENCES "CallRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "summary" TEXT NOT NULL,
  "intent" TEXT,
  "urgency" TEXT,
  "nextAction" TEXT,
  "extractedJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "AuditLog" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "actorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "entityId" TEXT,
  "meta" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity","entityId");
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
