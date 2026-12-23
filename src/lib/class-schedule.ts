import { getDb, prisma } from '@/lib/prisma';
import { expandWeekdayTokens, istParts, istToUtc, parseTimeSlot, toD1DateString } from '@/lib/batch-schedule';
import { toMinutes, rangesOverlap } from '@/lib/timeOverlap';
import type { ClassBatch, ClassInstance } from '@/generated/prisma/client';

/**
 * Class scheduling helpers.
 *
 * All classes run on IST (Asia/Kolkata, a fixed UTC+05:30 with no DST), so we do
 * the timezone maths by hand rather than pulling in a tz library. `ClassInstance.date`
 * always stores the class *start* as a UTC instant.
 */

export { istParts, istToUtc, parseTimeSlot };

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Resolve the Google Meet URL for an instance: per-instance override, else batch default. */
export function resolveMeetingLink(
    instance: Pick<ClassInstance, 'meetingLink'> & { batch: Pick<ClassBatch, 'meetingLink'> },
): string | null {
    return instance.meetingLink ?? instance.batch.meetingLink ?? null;
}

/**
 * The window during which a class can be joined: from 15 min before the start
 * to 15 min after the scheduled end.
 */
export function joinWindow(
    instance: Pick<ClassInstance, 'date'>,
    batch: Pick<ClassBatch, 'durationMin'>,
): { opensAt: Date; closesAt: Date } {
    const start = instance.date.getTime();
    return {
        opensAt: new Date(start - 15 * 60_000),
        closesAt: new Date(start + (batch.durationMin + 15) * 60_000),
    };
}

export function isJoinable(
    instance: Pick<ClassInstance, 'date'> & { status?: string | null },
    batch: Pick<ClassBatch, 'durationMin'>,
    now: Date = new Date(),
): boolean {
    if (instance.status) {
        const s = instance.status.toLowerCase();
        if (s === 'cancelled' || s === 'completed') {
            return false;
        }
    }
    const { opensAt, closesAt } = joinWindow(instance, batch);
    return now >= opensAt && now <= closesAt;
}

/** Helper to match a weekday against day strings/ranges ("Mon", "Mon-Fri", "Monday"). */
export function matchesDayOfWeek(days: string[] | string, weekday: string): boolean {
    const target = weekday.toLowerCase().slice(0, 3);
    return expandWeekdayTokens(days).some((d) => d.toLowerCase().slice(0, 3) === target);
}

/**
 * Whether a teacher (their own batch's default, or an explicit per-instance
 * substitute) is already committed to another class OR a 1:1 therapy session
 * whose time range overlaps this one. Checked whenever an admin creates a
 * one-time instance or reschedules/reassigns an existing one. Returns a
 * human-readable conflict description, or null if there's no clash.
 */
export async function assertNoInstanceConflict(params: {
    teacherId: string;
    date: Date;
    durationMin: number;
    excludeInstanceId?: string;
}): Promise<string | null> {
    const { teacherId, date, durationMin, excludeInstanceId } = params;
    const start = date.getTime();
    const end = start + durationMin * 60_000;
    // A generous +/-24h window comfortably contains anything that could
    // overlap this one, without scanning the whole table.
    const windowStart = new Date(start - 24 * 60 * 60_000);
    const windowEnd = new Date(start + 24 * 60 * 60_000);

    // 1. Check overlapping group class instances
    const candidates = await prisma.classInstance.findMany({
        where: {
            date: { gte: windowStart, lte: windowEnd },
            status: { not: 'Cancelled' },
            ...(excludeInstanceId ? { id: { not: excludeInstanceId } } : {}),
            OR: [
                { teacherId }, // an explicit substitute assignment on some other instance
                { teacherId: null, batch: { teacherId } }, // inherits its batch's own teacher
            ],
        },
        select: { date: true, batch: { select: { name: true, durationMin: true } } },
    });

    for (const c of candidates) {
        const cStart = c.date.getTime();
        const cEnd = cStart + c.batch.durationMin * 60_000;
        if (start < cEnd && cStart < end) {
            const when = new Date(cStart).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
            });
            return `This teacher already has "${c.batch.name}" at ${when} IST, which overlaps.`;
        }
    }

    // 2. Check overlapping 1:1 therapy / consultation bookings
    const bookings = await prisma.booking.findMany({
        where: {
            teacherId,
            status: { in: ['PENDING', 'CONFIRMED'] },
            date: {
                gte: new Date(start - 4 * 3_600_000),
                lte: new Date(end + 4 * 3_600_000),
            },
        },
        select: { date: true, type: true, user: { select: { name: true } } },
    });

    for (const b of bookings) {
        const bStart = b.date.getTime();
        const bEnd = bStart + 60 * 60_000; // standard 1:1 session is ~60 mins
        if (start < bEnd && bStart < end) {
            const when = new Date(bStart).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
            });
            const typeLabel = b.type.replace(/_/g, ' ').toLowerCase();
            return `This teacher already has a 1:1 ${typeLabel} with ${b.user?.name || 'a member'} at ${when} IST, which overlaps.`;
        }
    }

    return null;
}

/**
 * Compute all eligible UTC occurrence instants for a recurring batch across
 * `[0 .. daysAhead]` IST days starting from `now`. Returns `[]` if the time
 * slot cannot be parsed or no weekdays match.
 */
export function plannedDatesForBatch(params: {
    daysOfWeek: string[] | string;
    timeSlot: string;
    daysAhead?: number;
    now?: Date;
}): Date[] {
    const daysAhead = params.daysAhead ?? 6;
    let time: { hour: number; minute: number };
    try {
        time = parseTimeSlot(params.timeSlot);
    } catch {
        return [];
    }

    const today = istParts(params.now ?? new Date());
    const anchor = istToUtc(today.year, today.month1, today.day, 12, 0);
    const out: Date[] = [];

    for (let offset = 0; offset <= daysAhead; offset++) {
        const { year, month1, day, weekday } = istParts(new Date(anchor.getTime() + offset * 86_400_000));
        if (!matchesDayOfWeek(params.daysOfWeek, weekday)) continue;
        out.push(istToUtc(year, month1, day, time.hour, time.minute));
    }
    return out;
}

export interface EnsureInstancesResult {
    created: number;
    totalInWindow: number;
    skippedExisting: number;
}

/**
 * Materialise `ClassInstance` rows for active recurring batches across the next
 * `daysAhead` days (inclusive of today). Uses a single D1 batch with
 * `ON CONFLICT(batchId, date) DO NOTHING`, so retries never duplicate manual,
 * existing, or cancelled classes.
 */
export async function ensureInstancesDetailed(options?: {
    daysAhead?: number;
    batchId?: string;
    now?: Date;
}): Promise<EnsureInstancesResult> {
    const daysAhead = options?.daysAhead ?? 7;
    const now = options?.now ?? new Date();

    const batches = await prisma.classBatch.findMany({
        where: {
            active: true,
            planType: { in: ['EVERYDAY_YOGA', 'TRIAL'] },
            oneTime: false,
            ...(options?.batchId ? { id: options.batchId } : {}),
        },
    });
    if (batches.length === 0) return { created: 0, totalInWindow: 0, skippedExisting: 0 };

    const wanted: { batchId: string; date: Date }[] = [];
    for (const batch of batches) {
        const dates = plannedDatesForBatch({
            daysOfWeek: batch.daysOfWeek,
            timeSlot: batch.timeSlot,
            daysAhead,
            now,
        });
        for (const date of dates) {
            wanted.push({ batchId: batch.id, date });
        }
    }
    if (wanted.length === 0) return { created: 0, totalInWindow: 0, skippedExisting: 0 };

    const latest = wanted.reduce((max, w) => (w.date > max ? w.date : max), wanted[0].date);
    const earliest = wanted.reduce((min, w) => (w.date < min ? w.date : min), wanted[0].date);
    const existing = await prisma.classInstance.findMany({
        where: {
            date: { gte: new Date(earliest.getTime() - 1000), lte: new Date(latest.getTime() + 1000) },
            batchId: { in: batches.map((b) => b.id) },
        },
        select: { batchId: true, date: true },
    });
    const seen = new Set(existing.map((e) => `${e.batchId}|${e.date.getTime()}`));

    const toCreate = wanted.filter((w) => !seen.has(`${w.batchId}|${w.date.getTime()}`));
    const skippedExisting = wanted.length - toCreate.length;
    if (toCreate.length === 0) {
        return { created: 0, totalInWindow: wanted.length, skippedExisting };
    }

    const db = getDb();
    const stmt = db.prepare(
        `INSERT INTO "ClassInstance" ("id", "batchId", "date", "status")
         VALUES (?1, ?2, ?3, 'Scheduled')
         ON CONFLICT("batchId", "date") DO NOTHING`,
    );

    const CHUNK = 50;
    let created = 0;
    for (let i = 0; i < toCreate.length; i += CHUNK) {
        const slice = toCreate.slice(i, i + CHUNK);
        const results = await db.batch(
            slice.map((w) =>
                stmt.bind(`ci_${crypto.randomUUID().replace(/-/g, '')}`, w.batchId, toD1DateString(w.date)),
            ),
        );
        for (const r of results) {
            created += r.meta?.changes ?? 0;
        }
    }

    return { created, totalInWindow: wanted.length, skippedExisting };
}

export async function ensureInstances(daysAhead = 7): Promise<number> {
    const res = await ensureInstancesDetailed({ daysAhead });
    return res.created;
}

/**
 * Refuse a recurring batch that would double-book a teacher on an overlapping
 * IST weekday and time window against another active recurring batch.
 */
export async function assertNoTeacherConflict(params: {
    teacherId: string;
    timeSlot: string;
    durationMin: number;
    daysOfWeek: string[] | string;
    excludeId?: string;
}): Promise<string | null> {
    const days = expandWeekdayTokens(params.daysOfWeek);
    if (!days.length) return null;
    const start = toMinutes(params.timeSlot);
    const end = start + params.durationMin;

    const others = await prisma.classBatch.findMany({
        where: {
            teacherId: params.teacherId,
            active: true,
            oneTime: false,
            ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
        },
        select: { name: true, timeSlot: true, durationMin: true, daysOfWeek: true },
    });
    for (const other of others) {
        const otherDays = expandWeekdayTokens(other.daysOfWeek);
        if (!otherDays.some((d) => days.includes(d))) continue;
        let otherStart: number;
        try {
            otherStart = toMinutes(other.timeSlot);
        } catch {
            continue;
        }
        const otherEnd = otherStart + other.durationMin;
        if (rangesOverlap(start, end, otherStart, otherEnd)) {
            return `This teacher already has "${other.name}" at ${other.timeSlot} (${other.durationMin}min) on an overlapping day.`;
        }
    }
    return null;
}
