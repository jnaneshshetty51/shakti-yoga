-- Store the member's selected ClassBatch on checkout Payment rows so both
-- client-side /verify and server-side webhook/reconciliation set currentBatchId.
ALTER TABLE Payment ADD COLUMN batchId TEXT;
