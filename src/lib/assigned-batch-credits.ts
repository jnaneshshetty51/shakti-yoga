import { getDb } from './d1';

const CUTOVER_KEY = 'assigned_batch_credits_started_at';
const MAX_CLASSES_PER_RUN = 64;

// All interpolated identifiers in these helpers come from the SQL below or
// option-free, static app queries; never pass request input as an identifier.
function windowCovers(window: string, date: string) {
    return `julianday(${window}.effectiveFrom) <= julianday(${date})
        AND (${window}.effectiveUntil IS NULL OR julianday(${date}) < julianday(${window}.effectiveUntil))
        AND julianday(${window}.cycleStart) <= julianday(${date})
        AND julianday(${date}) < julianday(${window}.cycleEnd)`;
}

export function usesAssignedBillingAt(user: string, date: string) {
    return `EXISTS (
        SELECT 1 FROM AssignedBatchCreditWindow w
        JOIN Setting activation ON activation.key = '${CUTOVER_KEY}'
        WHERE w.userId = ${user}
          AND julianday(${date}) >= julianday(activation.value)
          AND ${windowCovers('w', date)}
    )`;
}

const DUE = `c.assignedCreditsSettledAt IS NULL
    AND c.status IN ('Scheduled', 'Completed')
    AND b.planType = 'EVERYDAY_YOGA' AND b.oneTime = 0
    AND COALESCE(c.openAccess, b.openAccess, 0) = 0
    AND c.date >= activation.value
    AND c.date <= ?1
    AND julianday(c.date, '+' || b.durationMin || ' minutes') <= julianday(?1)`;

export async function settleAssignedBatchCredits(now = new Date()) {
    const db = getDb();
    const timestamp = now.toISOString();
    await db.prepare(`
        INSERT INTO Setting (key, value, updatedAt) VALUES (?, ?, ?)
        ON CONFLICT(key) DO NOTHING
    `).bind(CUTOVER_KEY, timestamp, timestamp).run();

    const { results } = await db.prepare(`
        SELECT c.id FROM ClassInstance c JOIN ClassBatch b ON b.id = c.batchId
        JOIN Setting activation ON activation.key = '${CUTOVER_KEY}'
        WHERE ${DUE}
        ORDER BY c.date, c.id LIMIT ?2
    `).bind(timestamp, MAX_CLASSES_PER_RUN).all<{ id: string }>();

    let debited = 0;
    for (const { id } of results) {
        const charge = db.prepare(`
            INSERT INTO SessionCreditEntry (
                id, userId, delta, reason, cycleStart, assignedClassInstanceId, note, createdAt
            )
            SELECT lower(hex(randomblob(16))), w.userId, -1, 'CLASS_ASSIGNED',
                w.cycleStart, c.id, 'Assigned group class · ' || b.name || ' · ' || c.date, ?1
            FROM ClassInstance c
            JOIN ClassBatch b ON b.id = c.batchId
            JOIN AssignedBatchCreditWindow w ON w.batchId = c.batchId
            JOIN "User" u ON u.id = w.userId
            JOIN Setting activation ON activation.key = '${CUTOVER_KEY}'
            WHERE c.id = ?2 AND ${DUE}
              AND u.active = 1
              AND ${windowCovers('w', 'c.date')}
              AND (SELECT COALESCE(SUM(e.delta), 0) FROM SessionCreditEntry e
                   WHERE e.userId = w.userId AND e.cycleStart = w.cycleStart) > 0
              AND NOT EXISTS (
                  SELECT 1 FROM ClassAttendance a JOIN SessionCreditEntry e ON e.classAttendanceId = a.id
                  WHERE a.userId = w.userId AND a.classInstanceId = c.id
                  GROUP BY a.id HAVING SUM(e.delta) < 0
              )
            ON CONFLICT(userId, assignedClassInstanceId) DO NOTHING
        `).bind(timestamp, id);
        // Both writes succeed or fail together; a crash can retry any unfinished
        // class. Mark zero-balance classes settled too, so a future top-up never
        // unexpectedly pays off a class from the past.
        const markSettled = db.prepare(`
            UPDATE ClassInstance SET assignedCreditsSettledAt = ?1 WHERE id IN (
                SELECT c.id FROM ClassInstance c JOIN ClassBatch b ON b.id = c.batchId
                JOIN Setting activation ON activation.key = '${CUTOVER_KEY}'
                WHERE c.id = ?2 AND ${DUE}
            )
        `).bind(timestamp, id);
        const [applied] = await db.batch([charge, markSettled]);
        debited += applied.meta.changes;
    }
    return { classes: results.length, debited };
}
