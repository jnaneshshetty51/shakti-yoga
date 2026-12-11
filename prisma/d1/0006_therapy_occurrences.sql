ALTER TABLE Booking ADD COLUMN occurrenceDate DATETIME;
ALTER TABLE Booking ADD COLUMN planHeldStatus TEXT;
-- Keep historical duplicates intact while reserving the slot once.
UPDATE Booking SET occurrenceDate = date
WHERE planId IS NOT NULL AND id IN (SELECT MIN(id) FROM Booking WHERE planId IS NOT NULL GROUP BY planId, date);
CREATE UNIQUE INDEX Booking_plan_occurrence ON Booking(planId, occurrenceDate);
