import { getDb, prisma } from '@/lib/prisma';

/**
 * 1:1 Yoga Therapy schedule helpers.
 *
 * A TherapyPlan is allocated by the Shakti team (never self-booked by the
 * member): therapist, weekly days, IST start time, duration, window. Sessions
 * are materialised ahead of time as THERAPY_SESSION Bookings with planId set,
 * the same pattern as class instances (see lib/class-schedule.ts).
 *
 * All plan times are defined in IST (the studio's timezone) and stored as UTC
 * DateTimes; members see them rendered in their own stored timezone code
 * (lib/timezone.ts) — fixed offsets, so no DST transitions.
 */

const DAY_KEYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const IST_OFFSET_MIN = 5 * 60 + 30;

export const DEFAULT_SESSION_MINUTES = 45;
/** How far ahead upcoming plan sessions are materialised (the ensure cron tops this up daily). */
export const GENERATE_AHEAD_DAYS = 28;

export function parseDaysOfWeek(days: string): number[] {
    const out = new Set<number>();
    for (const part of days.split(',')) {
        const key = part.trim();
        const idx = DAY_KEYS.indexOf(key as (typeof DAY_KEYS)[number]);
        if (idx >= 0) out.add(idx);
    }
    return [...out].sort((a, b) => a - b);
}

export function daysOfWeekToString(days: number[]): string {
    return [...new Set(days)].sort((a, b) => a - b).map((d) => DAY_KEYS[d]).join(',');
}

/** Validate an "HH:MM" 24h time string. */
export function isValidTime(t: string): boolean {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

/** The UTC instant of the next occurrence of a weekday/time in IST strictly after `after`. */
export function nextIstOccurrence(dayIdx: number, hhmm: string, after: Date): Date {
    const [h, m] = hhmm.split(':').map(Number);
    // Calendar date in IST
    const ist = new Date(after.getTime() + IST_OFFSET_MIN * 60_000);
    ist.setUTCHours(0, 0, 0, 0);
    const addDays = (dayIdx - ist.getUTCDay() + 7) % 7;
    const day = new Date(ist.getTime() + addDays * 86_400_000);
    // Compose the UTC instant: IST calendar day at hh:mm IST -> UTC
    const utc = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), h, m, 0) - IST_OFFSET_MIN * 60_000);
    if (utc.getTime() <= after.getTime()) {
        return new Date(utc.getTime() + 7 * 86_400_000);
    }
    return utc;
}

/** Generate plan sessions between `from` and `until` (exclusive), skipping existing ones. */
export async function generatePlanSessions(
    planId: string,
    from: Date,
    until: Date,
): Promise<number> {
    const plan = await prisma.therapyPlan.findUnique({ where: { id: planId } });
    if (!plan || plan.status !== 'ACTIVE' || !plan.therapistId || !plan.startTime) return 0;
    // The recurring job and manual allocation must honor the same plan dates.
    if (plan.startDate && plan.startDate > from) from = plan.startDate;
    if (plan.endDate && plan.endDate < until) until = new Date(plan.endDate.getTime() + 1);
    if (from >= until) return 0;
    const days = parseDaysOfWeek(plan.daysOfWeek);
    if (days.length === 0) return 0;

    const duration = plan.durationMinutes || DEFAULT_SESSION_MINUTES;

    const db = getDb();
    const insert = db.prepare(`
        INSERT INTO Booking(id,userId,teacherId,type,status,date,planId,durationMinutes,occurrenceDate)
        SELECT ?, userId, therapistId, 'THERAPY_SESSION', 'CONFIRMED', ?2, id, durationMinutes, ?2
        FROM TherapyPlan WHERE id = ?3 AND status = 'ACTIVE' AND julianday(updatedAt) = julianday(?4)
        AND NOT EXISTS (
            SELECT 1 FROM Booking b WHERE b.status IN ('PENDING','CONFIRMED')
            AND (b.teacherId = TherapyPlan.therapistId OR b.userId = TherapyPlan.userId)
            AND julianday(b.date) < julianday(?2) + ?5 / 1440.0
            AND julianday(b.date) + coalesce(b.durationMinutes, 45) / 1440.0 > julianday(?2)
        )
        ON CONFLICT(planId, occurrenceDate) DO NOTHING
    `);
    const writes = [];
    const updatedAt = plan.updatedAt.toISOString().replace('Z', '+00:00');
    for (const day of days) {
        let slot = nextIstOccurrence(day, plan.startTime, new Date(+from - 1));
        while (slot < until) {
            writes.push(insert.bind(crypto.randomUUID(), slot.toISOString().replace('Z', '+00:00'), plan.id, updatedAt, duration));
            slot = new Date(+slot + 7 * 86_400_000);
        }
    }
    if (!writes.length) return 0;
    const results = await db.batch(writes);
    return results.reduce((total, result) => total + result.meta.changes, 0);
}

/**
 * Conflict check for a candidate session (therapist or student). Returns the
 * clashing booking descriptions, or [] — used by admin reschedule/allocation.
 * Overlap means the candidate window intersects an active session of that
 * person. Legacy rows (durationMinutes null) are treated as 45 minutes.
 */
export async function findSessionConflicts(params: {
    userId?: string;
    teacherId?: string;
    when: Date;
    durationMinutes?: number;
    ignoreBookingId?: string;
}): Promise<{ id: string; who: 'therapist' | 'student'; date: Date }[]> {
    const duration = params.durationMinutes || DEFAULT_SESSION_MINUTES;
    const start = params.when.getTime();
    const end = start + duration * 60_000;
    const window = { gte: new Date(start - 24 * 3_600_000), lt: new Date(end + 24 * 3_600_000) };
    const base = {
        status: { in: ['PENDING', 'CONFIRMED'] as ('PENDING' | 'CONFIRMED')[] },
        date: window,
        ...(params.ignoreBookingId ? { id: { not: params.ignoreBookingId } } : {}),
    };
    const clashes = await prisma.booking.findMany({
        where: {
            OR: [
                ...(params.teacherId ? [{ ...base, teacherId: params.teacherId }] : []),
                ...(params.userId ? [{ ...base, userId: params.userId }] : []),
            ],
        },
        select: { id: true, userId: true, teacherId: true, date: true, durationMinutes: true },
    });
    return clashes
        .filter((c) => {
            const s = c.date.getTime();
            const e = s + (c.durationMinutes || DEFAULT_SESSION_MINUTES) * 60_000;
            return s < end && e > start;
        })
        .map((c) => ({ id: c.id, who: params.teacherId && c.teacherId === params.teacherId ? 'therapist' as const : 'student' as const, date: c.date }));
}
