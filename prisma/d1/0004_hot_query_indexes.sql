-- Hot-path indexes. Every query below already exists in the app; these only
-- stop them scanning whole tables as the data grows.
--   Booking.userId       — /api/bookings, /api/me/home, admin member detail, member activity
--   Booking.teacherId    — teacher dashboard / sessions / earnings (date-ranged)
--   ClassBatch.teacherId — admin classes list, teacher instance lookups
--   ClassInstance.teacherId — substitute-teacher lookups on the teacher dashboard
--   Payment.userId       — /api/billing, /api/checkout/pending, /api/checkout/verify, /welcome
--   Payment.providerSubscriptionId — checkout verify + Razorpay webhook reconciliation
CREATE INDEX IF NOT EXISTS "Booking_userId_createdAt_idx" ON "Booking" ("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Booking_teacherId_date_idx" ON "Booking" ("teacherId", "date");
CREATE INDEX IF NOT EXISTS "ClassBatch_teacherId_idx" ON "ClassBatch" ("teacherId");
CREATE INDEX IF NOT EXISTS "ClassInstance_teacherId_idx" ON "ClassInstance" ("teacherId");
CREATE INDEX IF NOT EXISTS "Payment_userId_createdAt_idx" ON "Payment" ("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Payment_providerSubscriptionId_idx" ON "Payment" ("providerSubscriptionId");
