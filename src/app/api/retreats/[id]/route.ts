import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveRegion } from '@/lib/region';
import { getUsdToInrRate, convertForDisplay } from '@/lib/fx';

/** GET /api/retreats/[id] — a single published retreat/workshop/event (public). */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    const { id } = await context.params;
    const retreat = await prisma.retreat.findUnique({ where: { id } });
    if (!retreat || retreat.status !== 'PUBLISHED') {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    // Same "≈ in your own currency" figure /api/retreats adds to the listing, so
    // the detail screen doesn't show a bare ₹ amount to a visitor who pays in $.
    const target = (await resolveRegion()) === 'IN' ? 'INR' : 'USD';
    const source = retreat.currency === 'USD' ? 'USD' : 'INR';
    const converted =
        retreat.price != null && source !== target
            ? convertForDisplay(Number(retreat.price), retreat.currency, target, await getUsdToInrRate())
            : null;
    return NextResponse.json({ retreat: { ...retreat, converted } });
}
