-- 1:1 Yoga Therapy allocation: TherapyPlan + Booking.planId/durationMinutes.
-- Additive only — existing bookings keep working (planId NULL = self-booked legacy).

-- CreateTable
CREATE TABLE "TherapyPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "therapistId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AWAITING_ASSIGNMENT',
    "sessionsPerWeek" INTEGER NOT NULL DEFAULT 1,
    "durationMinutes" INTEGER NOT NULL DEFAULT 45,
    "daysOfWeek" TEXT NOT NULL DEFAULT '',
    "startTime" TEXT,
    "startDate" DATETIME,
    "endDate" DATETIME,
    "pausedAt" DATETIME,
    "pausedUntil" DATETIME,
    "assignedById" TEXT,
    "assignedAt" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TherapyPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TherapyPlan_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "TherapyPlan_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- Add optional columns in place so existing bookings and indexes stay intact.
ALTER TABLE "Booking" ADD COLUMN "planId" TEXT REFERENCES "TherapyPlan" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Booking" ADD COLUMN "durationMinutes" INTEGER;

CREATE INDEX "Booking_planId_date_idx" ON "Booking"("planId", "date");
CREATE INDEX "TherapyPlan_userId_status_idx" ON "TherapyPlan"("userId", "status");
CREATE INDEX "TherapyPlan_therapistId_status_idx" ON "TherapyPlan"("therapistId", "status");
CREATE INDEX "TherapyPlan_status_idx" ON "TherapyPlan"("status");
