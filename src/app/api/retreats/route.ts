import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { RetreatKind } from '@/generated/prisma/client';
import { resolveRegion } from '@/lib/region';
import { getUsdToInrRate, convertForDisplay } from '@/lib/fx';

/** GET /api/retreats — published retreats/workshops/events that haven't ended, soonest first. */
export async function GET(request: Request) {
    try {
        const kind = new URL(request.url).searchParams.get('kind');
        const now = new Date();
        const retreats = await prisma.retreat.findMany({
            where: {
                status: 'PUBLISHED',
                startDate: { gt: now },
                endDate: { gte: now },
                ...(kind && kind !== 'all' ? { kind: kind.toUpperCase() as RetreatKind } : {}),
            },
            orderBy: { startDate: 'asc' },
        });
        // Retreats are priced in one currency by the admin; also give the
        // visitor an approximate figure in their own ₹/$ region.
        const target = (await resolveRegion()) === 'IN' ? 'INR' : 'USD';
        const needsFx = retreats.some((r) => r.price != null && (r.currency === 'USD' ? 'USD' : 'INR') !== target);
        const rate = needsFx ? await getUsdToInrRate() : 0;
        return NextResponse.json({
            retreats: retreats.map((r) => ({
                ...r,
                converted: r.price != null && needsFx ? convertForDisplay(Number(r.price), r.currency, target, rate) : null,
            })),
        });
    } catch (error) {
        console.error('Retreats GET error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
