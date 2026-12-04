import { prisma } from '@/lib/prisma';
import { AttendanceStatus, SessionCreditReason } from '@/generated/prisma/client';
import type { Prisma } from '@/generated/prisma/client';
import { getPlan, type PlanConfig } from '@/lib/pricing';
import { localDayKey } from '@/lib/timezone';

/**
 * Session-credit ledger for capped group-class plans (monthly Everyday Yoga and
 * Family). One `CYCLE_GRANT` of `plan.sessionsPerCycle` is written when the plan
 * activates or renews; one `CLASS_ATTENDED` (-1) when a teacher confirms a member
 * Present; a `CLASS_REVERSED` (+1) if that confirmation is later corrected to
 * Absent. Balance for the live cycle is the sum of deltas whose `cycleStart`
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
    /** Sessions consumed this cycle (teacher-confirmed attendance, net of reversals). */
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
        select: { delta: true },
    });

    let granted = 0;
    let used = 0;
    for (const r of rows) {
        if (r.delta >= 0) granted += r.delta;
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

/**
 * Apply a teacher's attendance decisions for one class instance. Creates a
 * `ClassAttendance` row for a member the teacher adds who never tapped Join,
 * flips status, and keeps the credit ledger in step:
 *   CHECKED_IN/ABSENT → PRESENT  ⇒  −1 (CLASS_ATTENDED), capped plans only
 *   PRESENT → ABSENT             ⇒  +1 (CLASS_REVERSED)
 * Idempotent: re-confirming the same status is a no-op. All-or-nothing.
 */
export async function applyAttendance(
    classInstanceId: string,
    decisions: AttendanceDecision[],
    confirmedById: string,
): Promise<{ confirmed: number }> {
    if (decisions.length === 0) return { confirmed: 0 };

    // Not atomic on D1. Each decision re-reads its attendance row and ledger
    // entries, so re-running after a partial failure completes it without a
    // second debit; callers recount attendanceCount afterwards.
    return prisma.$transaction(async (tx) => {
        let confirmed = 0;

        for (const decision of decisions) {
            const target =
                decision.status === 'PRESENT' ? AttendanceStatus.PRESENT : AttendanceStatus.ABSENT;

            const existingAtt = await tx.classAttendance.findUnique({
                where: { userId_classInstanceId: { userId: decision.userId, classInstanceId } },
            });
            const att =
                existingAtt ??
                (await tx.classAttendance.create({
                    data: {
                        userId: decision.userId,
                        classInstanceId,
                        status: AttendanceStatus.CHECKED_IN,
                        addedByTeacher: true,
                    },
                }));
            // A brand-new row here means this member never tapped Join —
            // attendanceCount (the capacity gate's cached counter) must stay
            // in step with real attendance regardless of which path added it,
            // or a teacher adding forgotten check-ins silently desyncs it
            // from the room's actual headcount.
            if (!existingAtt) {
                await tx.classInstance.update({
                    where: { id: classInstanceId },
                    data: { attendanceCount: { increment: 1 } },
                });
            }

            // Net credit effect already recorded against this attendance row.
            const priorEntries = await tx.sessionCreditEntry.findMany({
                where: { classAttendanceId: att.id },
                select: { delta: true, cycleStart: true },
            });
            const consumed = priorEntries.reduce((s, e) => s + e.delta, 0) < 0;
            // If a correction lands after the original cycle has rolled over
            // (renewal happened in between), the reversal must still credit
            // back into the cycle the deduction actually came from — not the
            // subscription's *current* cycle, which would otherwise leak a
            // free session into an unrelated, later cycle while leaving the
            // original cycle's ledger permanently short.
            const deductionCycleStart = priorEntries.find((e) => e.delta < 0)?.cycleStart;

            if (att.status === target && (target !== AttendanceStatus.PRESENT || consumed)) {
                continue; // nothing to do
            }

            const sub = await tx.subscription.findUnique({
                where: { userId: decision.userId },
                select: { planKey: true, currentCycleStart: true },
            });
            const capped =
                !!sub?.currentCycleStart && sessionsPerCycleForPlanKey(sub.planKey) != null;

            if (target === AttendanceStatus.PRESENT && !consumed && capped) {
                await tx.sessionCreditEntry.create({
                    data: {
                        userId: decision.userId,
                        delta: -1,
                        reason: SessionCreditReason.CLASS_ATTENDED,
                        cycleStart: sub!.currentCycleStart!,
                        classAttendanceId: att.id,
                        createdById: confirmedById,
                    },
                });
            } else if (target === AttendanceStatus.ABSENT && consumed) {
                await tx.sessionCreditEntry.create({
                    data: {
                        userId: decision.userId,
                        delta: 1,
                        reason: SessionCreditReason.CLASS_REVERSED,
                        cycleStart: deductionCycleStart ?? sub?.currentCycleStart ?? att.joinedAt,
                        classAttendanceId: att.id,
                        createdById: confirmedById,
                    },
                });
            }

            await tx.classAttendance.update({
                where: { id: att.id },
                data: { status: target, confirmedAt: new Date(), confirmedById },
            });
            confirmed += 1;
        }

        return { confirmed };
    });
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
