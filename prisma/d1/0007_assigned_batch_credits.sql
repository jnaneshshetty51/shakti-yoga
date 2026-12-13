-- Additive rollout. Old attendance charges remain intact. The new cron sets
-- the cutover only once, when the new Worker is running (no historical backfill).
ALTER TABLE SessionCreditEntry ADD COLUMN assignedClassInstanceId TEXT;
CREATE UNIQUE INDEX SessionCreditEntry_userId_assignedClassInstanceId_key
    ON SessionCreditEntry(userId, assignedClassInstanceId);
ALTER TABLE ClassInstance ADD COLUMN assignedCreditsSettledAt DATETIME;
CREATE INDEX ClassInstance_assignedCreditsSettledAt_date_idx
    ON ClassInstance(assignedCreditsSettledAt, date);

-- Preserve which paid cycle and batch were in force at class start, even if an
-- admin switches the batch or a payment renews the cycle before the cron runs.
CREATE TABLE AssignedBatchCreditWindow (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    batchId TEXT NOT NULL,
    cycleStart DATETIME NOT NULL,
    cycleEnd DATETIME NOT NULL,
    effectiveFrom DATETIME NOT NULL,
    effectiveUntil DATETIME
);
CREATE INDEX AssignedBatchCreditWindow_batchId_effectiveFrom_idx
    ON AssignedBatchCreditWindow(batchId, effectiveFrom);
CREATE INDEX AssignedBatchCreditWindow_userId_effectiveUntil_idx
    ON AssignedBatchCreditWindow(userId, effectiveUntil);

INSERT INTO AssignedBatchCreditWindow (userId, batchId, cycleStart, cycleEnd, effectiveFrom)
SELECT userId, currentBatchId, currentCycleStart, renewalDate, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM Subscription
WHERE currentBatchId IS NOT NULL AND currentCycleStart IS NOT NULL
  AND planKey IN ('everyday','family') AND status IN ('ACTIVE','PAUSED','CANCELLED');

CREATE TRIGGER AssignedBatchCreditWindow_subscription_insert AFTER INSERT ON Subscription
WHEN NEW.currentBatchId IS NOT NULL AND NEW.currentCycleStart IS NOT NULL
    AND NEW.planKey IN ('everyday','family') AND NEW.status IN ('ACTIVE','PAUSED','CANCELLED')
BEGIN
    INSERT INTO AssignedBatchCreditWindow (userId, batchId, cycleStart, cycleEnd, effectiveFrom)
    VALUES (NEW.userId, NEW.currentBatchId, NEW.currentCycleStart, NEW.renewalDate, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;

CREATE TRIGGER AssignedBatchCreditWindow_subscription_update
AFTER UPDATE OF userId, currentBatchId, currentCycleStart, renewalDate, planKey, status ON Subscription
WHEN OLD.userId IS NOT NEW.userId OR OLD.currentBatchId IS NOT NEW.currentBatchId
    OR OLD.currentCycleStart IS NOT NEW.currentCycleStart OR OLD.renewalDate IS NOT NEW.renewalDate
    OR OLD.planKey IS NOT NEW.planKey OR OLD.status IS NOT NEW.status
BEGIN
    UPDATE AssignedBatchCreditWindow SET effectiveUntil = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE userId = OLD.userId AND effectiveUntil IS NULL;
    INSERT INTO AssignedBatchCreditWindow (userId, batchId, cycleStart, cycleEnd, effectiveFrom)
    SELECT NEW.userId, NEW.currentBatchId, NEW.currentCycleStart, NEW.renewalDate, strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE NEW.currentBatchId IS NOT NULL AND NEW.currentCycleStart IS NOT NULL
      AND NEW.planKey IN ('everyday','family') AND NEW.status IN ('ACTIVE','PAUSED','CANCELLED');
END;

CREATE TRIGGER AssignedBatchCreditWindow_subscription_delete AFTER DELETE ON Subscription
BEGIN
    UPDATE AssignedBatchCreditWindow SET effectiveUntil = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE userId = OLD.userId AND effectiveUntil IS NULL;
END;
