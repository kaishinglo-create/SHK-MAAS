-- CreateTable
CREATE TABLE "ErpRecord" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "number" TEXT,
    "data" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ErpRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ErpSequence" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "ErpSequence_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "reserved" INTEGER NOT NULL,
    "actual" INTEGER,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiBudget" (
    "key" TEXT NOT NULL,
    "limit" INTEGER NOT NULL,

    CONSTRAINT "AiBudget_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "ErpRecord_number_key" ON "ErpRecord"("number");

-- CreateIndex
CREATE INDEX "ErpRecord_kind_status_idx" ON "ErpRecord"("kind", "status");

-- CreateIndex
CREATE INDEX "AiUsage_month_userId_idx" ON "AiUsage"("month", "userId");

