import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import { getHabitSummary, setHabit, isHabitKind, writableDays, HABIT_SOURCES, HABIT_BY_KIND, type HabitSource } from '@/lib/habits';
import { checkAchievements, ACHIEVEMENTS, MAX_BADGE_REWARD_INR } from '@/lib/achievements';

export const dynamic = 'force-dynamic';

async function summaryFor(userId: string, timezone: string | null) {
    const [summary, earned, wallet] = await Promise.all([
        getHabitSummary(userId, timezone),
        prisma.userAchievement.findMany({ where: { userId }, select: { key: true, earnedAt: true } }),
        prisma.user.findUnique({ where: { id: userId }, select: { referralCreditBalance: true } }),
    ]);
    const earnedAt = new Map(earned.map((e) => [e.key, e.earnedAt.toISOString()]));
    return {
        ...summary,
        badges: ACHIEVEMENTS.filter((a) => a.rewardInr).map((a) => ({ ...a, earnedAt: earnedAt.get(a.key) ?? null })),
        walletInr: Number(wallet?.referralCreditBalance ?? 0),
        maxRewardInr: MAX_BADGE_REWARD_INR,
    };
}

/** GET /api/me/habits — today's habits, streaks, the last 7 days and habit badges. */
export async function GET() {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const user = await prisma.user.findUnique({ where: { id: session.id }, select: { timezone: true } });
    return NextResponse.json(await summaryFor(session.id, user?.timezone ?? null), { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * POST /api/me/habits { kind, value, day?, source? } — set today's (or
 * yesterday's) value for one habit. Steps synced from Apple Health / Health
 * Connect send the day's total with that source. Returns the fresh summary plus
 * any badges just earned.
 */
export async function POST(request: Request) {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { allowed } = await rateLimit(`habits:${session.id}`, 240, 60 * 60 * 1000);
    if (!allowed) return NextResponse.json({ error: 'Too many updates — try again shortly.' }, { status: 429 });

    const body = await request.json().catch(() => ({}));
    if (!isHabitKind(body.kind)) return NextResponse.json({ error: 'Unknown habit.' }, { status: 400 });
    const value = Number(body.value);
    if (!Number.isFinite(value) || value < 0) return NextResponse.json({ error: 'Invalid value.' }, { status: 400 });

    const source: HabitSource = HABIT_SOURCES.includes(body.source) ? body.source : 'manual';
    // Device health data only for steps.
    if (source !== 'manual' && body.kind !== 'steps') {
        return NextResponse.json({ error: 'Only steps can be synced from a health app.' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { id: session.id }, select: { timezone: true } });
    const days = writableDays(user?.timezone);
    const day = typeof body.day === 'string' ? body.day : days[0];
    if (!days.includes(day)) return NextResponse.json({ error: 'You can only log today or yesterday.' }, { status: 400 });

    await setHabit(session.id, day, body.kind, Math.min(value, HABIT_BY_KIND.get(body.kind)!.max), source);
    const newBadges = await checkAchievements(session.id).catch(() => []);

    return NextResponse.json({
        ...(await summaryFor(session.id, user?.timezone ?? null)),
        newBadges,
    });
}
