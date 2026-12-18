-- Additive: material ledger, reservations, purchase orders, goods receipts.
DO $$ BEGIN CREATE TYPE "MaterialMovementType" AS ENUM ('ACCESS','CONSUMPTION','RETURN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "MaterialReservationStatus" AS ENUM ('ACTIVE','RELEASED','FULFILLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT','PARTIALLY_RECEIVED','RECEIVED','CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "MaterialStock" (
  "materialId" TEXT NOT NULL,
  "physicalQtyMilli" INTEGER NOT NULL DEFAULT 0,
  "reservedQtyMilli" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaterialStock_pkey" PRIMARY KEY ("materialId"),
  CONSTRAINT "MaterialStock_physical_nonneg" CHECK ("physicalQtyMilli" >= 0),
  CONSTRAINT "MaterialStock_reserved_nonneg" CHECK ("reservedQtyMilli" >= 0),
  CONSTRAINT "MaterialStock_reserved_le_physical" CHECK ("reservedQtyMilli" <= "physicalQtyMilli")
);

CREATE TABLE IF NOT EXISTS "MaterialReservation" (
  "id" TEXT NOT NULL,
  "materialId" TEXT NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "quantityMilli" INTEGER NOT NULL,
  "remainingMilli" INTEGER NOT NULL,
  "unit" TEXT NOT NULL,
  "status" "MaterialReservationStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdById" TEXT,
  "releasedAt" TIMESTAMP(3),
  "fulfilledAt" TIMESTAMP(3),
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaterialReservation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MaterialReservation_qty_pos" CHECK ("quantityMilli" > 0),
  CONSTRAINT "MaterialReservation_remaining_nonneg" CHECK ("remainingMilli" >= 0),
  CONSTRAINT "MaterialReservation_remaining_le_qty" CHECK ("remainingMilli" <= "quantityMilli")
);

CREATE TABLE IF NOT EXISTS "PurchaseOrder" (
  "id" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
  "notes" TEXT,
  "createdById" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PurchaseOrderLine" (
  "id" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "materialId" TEXT NOT NULL,
  "quantityMilli" INTEGER NOT NULL,
  "receivedQtyMilli" INTEGER NOT NULL DEFAULT 0,
  "unit" TEXT NOT NULL,
  "unitCostCents" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PurchaseOrderLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PurchaseOrderLine_qty_pos" CHECK ("quantityMilli" > 0),
  CONSTRAINT "PurchaseOrderLine_received_nonneg" CHECK ("receivedQtyMilli" >= 0),
  CONSTRAINT "PurchaseOrderLine_received_le_qty" CHECK ("receivedQtyMilli" <= "quantityMilli")
);

CREATE TABLE IF NOT EXISTS "GoodsReceipt" (
  "id" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT,
  "createdById" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GoodsReceipt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "GoodsReceiptLine" (
  "id" TEXT NOT NULL,
  "goodsReceiptId" TEXT NOT NULL,
  "purchaseOrderLineId" TEXT NOT NULL,
  "quantityMilli" INTEGER NOT NULL,
  "unitCostCents" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GoodsReceiptLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GoodsReceiptLine_qty_pos" CHECK ("quantityMilli" > 0)
);

CREATE TABLE IF NOT EXISTS "MaterialMovement" (
  "id" TEXT NOT NULL,
  "materialId" TEXT NOT NULL,
  "type" "MaterialMovementType" NOT NULL,
  "quantityMilli" INTEGER NOT NULL,
  "unit" TEXT NOT NULL,
  "unitCostCents" INTEGER,
  "totalCostCents" INTEGER,
  "workOrderId" TEXT,
  "reservationId" TEXT,
  "sourceMovementId" TEXT,
  "goodsReceiptLineId" TEXT,
  "note" TEXT,
  "createdById" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaterialMovement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MaterialMovement_qty_pos" CHECK ("quantityMilli" > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "MaterialReservation_idempotencyKey_key" ON "MaterialReservation"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "MaterialReservation_materialId_status_idx" ON "MaterialReservation"("materialId","status");
CREATE INDEX IF NOT EXISTS "MaterialReservation_workOrderId_status_idx" ON "MaterialReservation"("workOrderId","status");
CREATE UNIQUE INDEX IF NOT EXISTS "MaterialMovement_idempotencyKey_key" ON "MaterialMovement"("idempotencyKey");
CREATE UNIQUE INDEX IF NOT EXISTS "MaterialMovement_goodsReceiptLineId_key" ON "MaterialMovement"("goodsReceiptLineId");
CREATE INDEX IF NOT EXISTS "MaterialMovement_materialId_createdAt_idx" ON "MaterialMovement"("materialId","createdAt");
CREATE INDEX IF NOT EXISTS "MaterialMovement_workOrderId_createdAt_idx" ON "MaterialMovement"("workOrderId","createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "PurchaseOrder_idempotencyKey_key" ON "PurchaseOrder"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "PurchaseOrderLine_purchaseOrderId_idx" ON "PurchaseOrderLine"("purchaseOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "GoodsReceipt_idempotencyKey_key" ON "GoodsReceipt"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "GoodsReceiptLine_goodsReceiptId_idx" ON "GoodsReceiptLine"("goodsReceiptId");

DO $$ BEGIN ALTER TABLE "MaterialStock" ADD CONSTRAINT "MaterialStock_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialReservation" ADD CONSTRAINT "MaterialReservation_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialReservation" ADD CONSTRAINT "MaterialReservation_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialReservation" ADD CONSTRAINT "MaterialReservation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialMovement" ADD CONSTRAINT "MaterialMovement_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialMovement" ADD CONSTRAINT "MaterialMovement_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialMovement" ADD CONSTRAINT "MaterialMovement_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "MaterialReservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialMovement" ADD CONSTRAINT "MaterialMovement_sourceMovementId_fkey" FOREIGN KEY ("sourceMovementId") REFERENCES "MaterialMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialMovement" ADD CONSTRAINT "MaterialMovement_goodsReceiptLineId_fkey" FOREIGN KEY ("goodsReceiptLineId") REFERENCES "GoodsReceiptLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MaterialMovement" ADD CONSTRAINT "MaterialMovement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_goodsReceiptId_fkey" FOREIGN KEY ("goodsReceiptId") REFERENCES "GoodsReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_purchaseOrderLineId_fkey" FOREIGN KEY ("purchaseOrderLineId") REFERENCES "PurchaseOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
