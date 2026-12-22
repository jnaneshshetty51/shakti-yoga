import { getDb, prisma } from '@/lib/prisma';
import { AttendanceStatus, SessionCreditReason } from '@/generated/prisma/client';
import type { Prisma } from '@/generated/prisma/client';
import { getPlan, PLANS, type PlanConfig } from '@/lib/pricing';
import { localDayKey } from '@/lib/timezone';
import { usesAssignedBillingAt } from '@/lib/assigned-batch-credits';

/**
 * Session-credit ledger for capped group-class plans (monthly Everyday Yoga and
 * Family). One `CYCLE_GRANT` of `plan.sessionsPerCycle` is written when the plan
 * activates or renews. Assigned members receive one CLASS_ASSIGNED debit per
 * eligible completed class; attendance is separate. Older classes and members
 * without a billing assignment retain CLASS_ATTENDED / CLASS_REVERSED behavior. Balance for the live cycle is the sum of deltas whose `cycleStart`
 * matches `Subscription.currentCycleStart` — a renewal opens a new window, so
 * unused credits from the previous cycle stop counting (no rollover).
 *
 * Uncapped plans (annual Everyday/Family, Starter, Yoga Therapy) have
 * `sessionsPerCycle === null`: no grant, no ledger entries, and
 * `getSessionBalance` returns `null` for them.
 */

export interface SessionBalance {
    /** ISO timestamp — start of the active credit window. */
    cycleStart: string;
    /** ISO timestamp — when the window rolls over (the subscription renewal date). */
    cycleEnd: string;
    /** Sessions granted this cycle (grant + any purchases + positive adjustments). */
    granted: number;
    /** Sessions consumed this cycle (assigned classes, legacy confirmed attendance, and net adjustments). */
    used: number;
    /** granted − used. Zero means the member must buy an extra session to join again. */
    remaining: number;
    /** The plan's per-cycle allowance, for "N / {perCycle}" display. */
    perCycle: number;
}

type Tx = Prisma.TransactionClient;

/** The capped-plan allowance for a plan key, or `null` if the plan is uncapped. */
export function sessionsPerCycleForPlanKey(planKey: string | null | undefined): number | null {
    return getPlan(planKey).sessionsPerCycle;
}

/**
 * Write the per-cycle grant for a freshly activated/renewed capped plan.
 * No-op for uncapped plans. Idempotent per (user, cycleStart).
 */
export async function grantCycleCredits(
    userId: string,
    plan: PlanConfig,
    cycleStart: Date,
    client: Tx | typeof prisma = prisma,
): Promise<void> {
    if (plan.sessionsPerCycle == null || plan.sessionsPerCycle <= 0) return;

    const existing = await client.sessionCreditEntry.findFirst({
        where: { userId, cycleStart, reason: SessionCreditReason.CYCLE_GRANT },
        select: { id: true },
    });
    if (existing) return;

    await client.sessionCreditEntry.create({
        data: {
            userId,
            delta: plan.sessionsPerCycle,
            reason: SessionCreditReason.CYCLE_GRANT,
            cycleStart,
            note: `${plan.name} — ${plan.sessionsPerCycle} sessions for this cycle`,
        },
    });
}

/** The live session-credit balance, or `null` if the member's plan is uncapped. */
export async function getSessionBalance(userId: string): Promise<SessionBalance | null> {
    const sub = await prisma.subscription.findUnique({
        where: { userId },
        select: { planKey: true, currentCycleStart: true, renewalDate: true },
    });
    if (!sub || !sub.currentCycleStart) return null;

    const perCycle = sessionsPerCycleForPlanKey(sub.planKey);
    if (perCycle == null) return null;

    const rows = await prisma.sessionCreditEntry.findMany({
        where: { userId, cycleStart: sub.currentCycleStart },
        select: { delta: true, reason: true },
    });

    let granted = 0;
    let used = 0;
    for (const r of rows) {
        if (r.delta >= 0 && r.reason !== SessionCreditReason.CLASS_REVERSED) granted += r.delta;
        else used -= r.delta;
    }

    return {
        cycleStart: sub.currentCycleStart.toISOString(),
        cycleEnd: sub.renewalDate.toISOString(),
        granted,
        used,
        remaining: granted - used,
        perCycle,
    };
}

/**
 * Whether the member may still join a group class under their plan's session cap.
 * `capped: false` for uncapped plans (always allowed here — other checks still
 * apply). `remaining` is `null` when uncapped.
 */
export async function checkSessionAllowance(
    userId: string,
): Promise<{ capped: boolean; remaining: number | null; ok: boolean }> {
    const balance = await getSessionBalance(userId);
    if (!balance) return { capped: false, remaining: null, ok: true };
    return { capped: true, remaining: balance.remaining, ok: balance.remaining > 0 };
}

export interface AttendanceDecision {
    userId: string;
    status: 'PRESENT' | 'ABSENT';
}

const UNCAPPED_PLAN_KEYS = Object.values(PLANS)
    .filter((plan) => plan.sessionsPerCycle == null)
    .map((plan) => plan.key);

/**
 * Atomically apply each attendance decision and its ledger change in a D1 batch.
 * A retry skips existing attendance rows and only changes the net debit when
 * needed. Corrections return the credit to the cycle that was charged.
 */
export async function applyAttendance(
    classInstanceId: string,
    decisions: AttendanceDecision[],
    confirmedById: string,
): Promise<{ confirmed: number }> {
    if (decisions.length === 0) return { confirmed: 0 };
    const db = getDb();
    let confirmed = 0;

    for (const { userId, status } of decisions) {
        const attendanceId = crypto.randomUUID();
        const entryId = crypto.randomUUID();
        const now = new Date().toISOString();
        const insertAttendance = db.prepare(`
            INSERT INTO ClassAttendance (id, userId, classInstanceId, joinedAt, status, addedByTeacher)
            VALUES (?, ?, ?, ?, 'CHECKED_IN', 1)
            ON CONFLICT (userId, classInstanceId) DO NOTHING
        `).bind(attendanceId, userId, classInstanceId, now);
        const updateCount = db.prepare(`
            UPDATE ClassInstance SET attendanceCount = attendanceCount + 1
            WHERE id = ? AND EXISTS (SELECT 1 FROM ClassAttendance WHERE id = ?)
        `).bind(classInstanceId, attendanceId);

        const ledgerBalance = `(SELECT COALESCE(SUM(delta), 0) FROM SessionCreditEntry WHERE classAttendanceId = attendance.id)`;
        const writeLedger = status === 'PRESENT'
            ? db.prepare(`
                INSERT INTO SessionCreditEntry (id, userId, delta, reason, cycleStart, classAttendanceId, createdById, createdAt)
                SELECT ?, attendance.userId, -1, 'CLASS_ATTENDED', subscription.currentCycleStart, attendance.id, ?, ?
                FROM ClassAttendance attendance
                JOIN Subscription subscription ON subscription.userId = attendance.userId
                JOIN ClassInstance instance ON instance.id = attendance.classInstanceId
                WHERE attendance.userId = ? AND attendance.classInstanceId = ?
                    AND attendance.status <> 'PRESENT'
                    AND NOT ${usesAssignedBillingAt('attendance.userId', 'instance.date')}
                    AND subscription.currentCycleStart IS NOT NULL
                    AND COALESCE(subscription.planKey, '') NOT IN (${UNCAPPED_PLAN_KEYS.map(() => '?').join(', ')})
                    AND ${ledgerBalance} >= 0
            `).bind(entryId, confirmedById, now, userId, classInstanceId, ...UNCAPPED_PLAN_KEYS)
            : db.prepare(`
                INSERT INTO SessionCreditEntry (id, userId, delta, reason, cycleStart, classAttendanceId, createdById, createdAt)
                SELECT ?, attendance.userId, 1, 'CLASS_REVERSED', (
                    SELECT cycleStart FROM SessionCreditEntry
                    WHERE classAttendanceId = attendance.id AND delta < 0 ORDER BY rowid DESC LIMIT 1
                ), attendance.id, ?, ?
                FROM ClassAttendance attendance
                WHERE attendance.userId = ? AND attendance.classInstanceId = ? AND ${ledgerBalance} < 0
            `).bind(entryId, confirmedById, now, userId, classInstanceId);

        const updateAttendance = db.prepare(`
            UPDATE ClassAttendance SET status = ?, confirmedAt = ?, confirmedById = ?
            WHERE userId = ? AND classInstanceId = ?
                AND (status <> ? OR EXISTS (SELECT 1 FROM SessionCreditEntry WHERE id = ?))
        `).bind(status, now, confirmedById, userId, classInstanceId, status, entryId);

        const [, , , result] = await db.batch([insertAttendance, updateCount, writeLedger, updateAttendance]);
        confirmed += result.meta.changes;
    }

    return { confirmed };
}

/** Manual balance correction from the admin console. */
export async function adminAdjustCredits(
    userId: string,
    delta: number,
    note: string,
    adminId: string,
): Promise<SessionBalance | null> {
    const sub = await prisma.subscription.findUnique({
        where: { userId },
        select: { planKey: true, currentCycleStart: true },
    });
    if (!sub?.currentCycleStart || sessionsPerCycleForPlanKey(sub.planKey) == null) {
        throw new Error('This member is not on a capped session plan.');
    }
    if (!Number.isInteger(delta) || delta === 0) {
        throw new Error('Adjustment must be a non-zero whole number.');
    }

    await prisma.sessionCreditEntry.create({
        data: {
            userId,
            delta,
            reason: SessionCreditReason.ADMIN_ADJUST,
            cycleStart: sub.currentCycleStart,
            note: note.trim() || 'Manual adjustment',
            createdById: adminId,
        },
    });

    return getSessionBalance(userId);
}

export interface SessionHistoryRow {
    id: string;
    date: string;
    batchName: string;
    batchTime: string;
    teacherName: string;
    status: AttendanceStatus;
}

/** Per-class attendance history for the member, newest first. */
export async function listSessionHistory(userId: string, limit = 60): Promise<SessionHistoryRow[]> {
    const rows = await prisma.classAttendance.findMany({
        where: { userId },
        select: {
            id: true,
            status: true,
            classInstance: {
                select: {
                    date: true,
                    batch: { select: { name: true, timeSlot: true, teacher: { select: { name: true } } } },
                    teacher: { select: { name: true } }, // substitute teacher
                },
            },
        },
        orderBy: { classInstance: { date: 'desc' } },
        take: limit,
    });

    return rows.map((r) => ({
        id: r.id,
        date: r.classInstance.date.toISOString(),
        batchName: r.classInstance.batch.name,
        batchTime: r.classInstance.batch.timeSlot,
        teacherName: r.classInstance.teacher?.name ?? r.classInstance.batch.teacher.name,
        status: r.status,
    }));
}

export interface SessionStats {
    totalThisCycle: number;
    totalAllTime: number;
    currentStreak: number;
}

/** Summary stats for the session-history screen. */
export async function getSessionStats(userId: string): Promise<SessionStats> {
    const [user, sub] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
        prisma.subscription.findUnique({ where: { userId }, select: { currentCycleStart: true } }),
    ]);

    const [allTime, thisCycle, recentDates] = await Promise.all([
        prisma.classAttendance.count({
            where: { userId, status: { in: ['PRESENT', 'CHECKED_IN'] } },
        }),
        sub?.currentCycleStart
            ? prisma.classAttendance.count({
                where: {
                    userId,
                    status: { in: ['PRESENT', 'CHECKED_IN'] },
                    classInstance: { date: { gte: sub.currentCycleStart } },
                },
            })
            : Promise.resolve(0),
        // Last 60 unique attendance dates to calculate streak
        prisma.classAttendance.findMany({
            where: { userId, status: { in: ['PRESENT', 'CHECKED_IN'] } },
            select: { classInstance: { select: { date: true } } },
            orderBy: { classInstance: { date: 'desc' } },
            take: 60,
        }),
    ]);

    // Calculate streak: consecutive days with attendance, bucketed by the member's own
    // calendar day (not UTC) — an early-morning IST class must count for "today", not
    // silently roll onto the previous UTC date. See src/lib/timezone.ts.
    let streak = 0;
    const uniqueDates = [...new Set(recentDates.map((r) => localDayKey(r.classInstance.date, user?.timezone)))].sort(
        (a, b) => b.localeCompare(a),
    );

    if (uniqueDates.length > 0) {
        const today = localDayKey(new Date(), user?.timezone);
        const yesterday = localDayKey(new Date(Date.now() - 86_400_000), user?.timezone);

        // Allow streak to start from today or yesterday
        if (uniqueDates[0] === today || uniqueDates[0] === yesterday) {
            let expected = new Date(`${uniqueDates[0]}T00:00:00.000Z`);
            for (const d of uniqueDates) {
                if (d === expected.toISOString().slice(0, 10)) {
                    streak++;
                    expected = new Date(expected.getTime() - 86_400_000);
                } else {
                    break;
                }
            }
        }
    }

    return { totalThisCycle: thisCycle, totalAllTime: allTime, currentStreak: streak };
}
