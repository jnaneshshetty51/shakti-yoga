import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { generatePlanSessions, GENERATE_AHEAD_DAYS } from '@/lib/therapy';
import { constantTimeEqual } from '@/lib/constant-time';

/**
 * Daily cron top-up: materialise the next GENERATE_AHEAD_DAYS days of sessions
 * for every ACTIVE TherapyPlan (same idea as ensure-instances for group
 * classes). Protect with CRON_SECRET:
 *
 *   curl -H "x-cron-secret: $CRON_SECRET" https://host/api/cron/ensure-therapy-sessions
 */
export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
        return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
    }
    if (!constantTimeEqual(request.headers.get('x-cron-secret') ?? '', secret)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
        const plans = await prisma.therapyPlan.findMany({
            where: { status: 'ACTIVE', therapistId: { not: null }, startTime: { not: null }, daysOfWeek: { not: '' } },
            select: { id: true },
        });
        const from = new Date();
        const until = new Date(Date.now() + GENERATE_AHEAD_DAYS * 86_400_000);
        let created = 0;
        const perPlan: Record<string, number> = {};
        for (const p of plans) {
            const n = await generatePlanSessions(p.id, from, until);
            perPlan[p.id] = n;
            created += n;
        }
        return NextResponse.json({ ok: true, plans: plans.length, created, perPlan });
    } catch (error) {
        console.error('cron ensure-therapy-sessions failed:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
