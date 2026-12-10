-- Promo codes / discount campaigns.
-- Generated with `prisma migrate diff --from-schema <HEAD schema> --to-schema prisma/schema.prisma --script`,
-- then hand edited the same way prisma/d1/0001_init.sql was:
--   Hand edit: COLLATE NOCASE on the promo code columns, so a campaign is unique
--     and looked up case-insensitively ("diwali25" == "DIWALI25"). The app also
--     normalises before writing; this makes it impossible to get wrong.
--   Hand edit: the Payment columns are ALTER TABLE ADD COLUMN instead of the
--     CREATE-new/DROP/RENAME table rebuild `migrate diff` emits. Payment holds
--     financial history and is not empty in production; a nullable column with no
--     constraint is additive, whereas a rebuild rewrites every row and would have
--     to be re-verified against the live data for no benefit.
--   Hand edit: IF NOT EXISTS on every statement, matching 0002, so re-applying is
--     harmless (D1 has no transaction wrapper here to roll a partial run back).
--
-- Money on these tables is INTEGER MINOR UNITS (paise / cents). The counters on
-- PromoCampaign (redeemedCount, discountSpentMinor, revenueMinor) are recomputed
-- from the PromoRedemption ledger inside a conditional single-statement write —
-- see the note in src/lib/promo.ts on why `$transaction` is not an atomicity
-- guarantee on D1.

-- CreateTable
CREATE TABLE IF NOT EXISTS "PromoCampaign" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT COLLATE NOCASE NOT NULL,
    "campaignName" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "discountType" TEXT NOT NULL,
    "percent" INTEGER,
    "amountMinor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "maxDiscountMinor" INTEGER,
    "minPurchaseMinor" INTEGER,
    "startsAt" DATETIME,
    "expiresAt" DATETIME,
    "usageLimit" INTEGER,
    "perUserLimit" INTEGER,
    "budgetMinor" INTEGER,
    "allowStacking" BOOLEAN NOT NULL DEFAULT false,
    "firstPurchaseOnly" BOOLEAN NOT NULL DEFAULT false,
    "trialScope" TEXT NOT NULL DEFAULT 'ANY',
    "customerScope" TEXT NOT NULL DEFAULT 'ALL',
    "planScope" TEXT NOT NULL DEFAULT 'ALL',
    "classScope" TEXT NOT NULL DEFAULT 'ALL',
    "restoreOnRefund" BOOLEAN NOT NULL DEFAULT false,
    "redeemedCount" INTEGER NOT NULL DEFAULT 0,
    "discountSpentMinor" INTEGER NOT NULL DEFAULT 0,
    "revenueMinor" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdByEmail" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PromoPlanTarget" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "campaignId" TEXT NOT NULL,
    "planKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PromoPlanTarget_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PromoCampaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
-- batchId carries a foreign key rather than being a bare string so a campaign can
-- never point at a batch that no longer exists; deleting the batch takes its
-- targeting rows with it.
CREATE TABLE IF NOT EXISTS "PromoBatchTarget" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "campaignId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PromoBatchTarget_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PromoCampaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PromoBatchTarget_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ClassBatch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PromoCustomerTarget" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PromoCustomerTarget_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PromoCampaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PromoCustomerTarget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PromoReservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "paymentId" TEXT,
    "grossMinor" INTEGER NOT NULL,
    "discountMinor" INTEGER NOT NULL,
    "netMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "planKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PromoReservation_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PromoCampaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PromoReservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PromoReservation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PromoRedemption" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "paymentId" TEXT,
    "reservationId" TEXT,
    "code" TEXT COLLATE NOCASE NOT NULL,
    "discountType" TEXT NOT NULL,
    "percent" INTEGER,
    "amountMinor" INTEGER,
    "maxDiscountMinor" INTEGER,
    "restoreOnRefund" BOOLEAN NOT NULL DEFAULT false,
    "grossMinor" INTEGER NOT NULL,
    "discountMinor" INTEGER NOT NULL,
    "netMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "planKey" TEXT,
    "planType" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "redeemedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" DATETIME,
    CONSTRAINT "PromoRedemption_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PromoCampaign" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PromoRedemption_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PromoRedemption_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- AlterTable: additive only, existing rows keep NULL / 0.
ALTER TABLE "Payment" ADD COLUMN "promoCampaignId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "promoCode" TEXT COLLATE NOCASE;
ALTER TABLE "Payment" ADD COLUMN "promoDiscountApplied" REAL NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PromoCampaign_code_key" ON "PromoCampaign"("code");
CREATE INDEX IF NOT EXISTS "PromoCampaign_status_expiresAt_idx" ON "PromoCampaign"("status", "expiresAt");
CREATE INDEX IF NOT EXISTS "PromoCampaign_status_startsAt_idx" ON "PromoCampaign"("status", "startsAt");
CREATE INDEX IF NOT EXISTS "PromoCampaign_createdById_idx" ON "PromoCampaign"("createdById");
CREATE INDEX IF NOT EXISTS "PromoPlanTarget_planKey_idx" ON "PromoPlanTarget"("planKey");
CREATE UNIQUE INDEX IF NOT EXISTS "PromoPlanTarget_campaignId_planKey_key" ON "PromoPlanTarget"("campaignId", "planKey");
CREATE INDEX IF NOT EXISTS "PromoBatchTarget_batchId_idx" ON "PromoBatchTarget"("batchId");
CREATE UNIQUE INDEX IF NOT EXISTS "PromoBatchTarget_campaignId_batchId_key" ON "PromoBatchTarget"("campaignId", "batchId");
CREATE INDEX IF NOT EXISTS "PromoCustomerTarget_userId_idx" ON "PromoCustomerTarget"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "PromoCustomerTarget_campaignId_userId_key" ON "PromoCustomerTarget"("campaignId", "userId");
CREATE INDEX IF NOT EXISTS "PromoReservation_campaignId_status_expiresAt_idx" ON "PromoReservation"("campaignId", "status", "expiresAt");
CREATE INDEX IF NOT EXISTS "PromoReservation_userId_status_idx" ON "PromoReservation"("userId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "PromoReservation_paymentId_key" ON "PromoReservation"("paymentId");
CREATE UNIQUE INDEX IF NOT EXISTS "PromoRedemption_paymentId_key" ON "PromoRedemption"("paymentId");
CREATE UNIQUE INDEX IF NOT EXISTS "PromoRedemption_reservationId_key" ON "PromoRedemption"("reservationId");
CREATE INDEX IF NOT EXISTS "PromoRedemption_campaignId_userId_status_idx" ON "PromoRedemption"("campaignId", "userId", "status");
CREATE INDEX IF NOT EXISTS "PromoRedemption_campaignId_redeemedAt_idx" ON "PromoRedemption"("campaignId", "redeemedAt");
CREATE INDEX IF NOT EXISTS "PromoRedemption_userId_idx" ON "PromoRedemption"("userId");
CREATE INDEX IF NOT EXISTS "Payment_promoCampaignId_idx" ON "Payment"("promoCampaignId");
