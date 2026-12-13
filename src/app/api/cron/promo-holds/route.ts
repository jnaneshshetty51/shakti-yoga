import { NextResponse } from 'next/server';
import { sweepExpiredPromoHolds } from '@/lib/promo';
import { constantTimeEqual } from '@/lib/constant-time';

/**
 * Release promo holds whose checkout was never finished.
 *
 * A hold expires on its own — `reservePromo`'s guards ignore any reservation past
 * `expiresAt`, so an abandoned checkout stops consuming the campaign's usage limit
 * and budget the moment it ages out, with or without this route. What the sweep adds
 * is bookkeeping: flipping those rows to RELEASED so the admin dashboard's "open
 * holds" count and the CSV export describe reality instead of relying on a timestamp
 * comparison. Safe to run as often as you like.
 *
 * Protect with CRON_SECRET, like the other cron routes:
 *   curl -H "x-cron-secret: $CRON_SECRET" https://host/api/cron/promo-holds
 */
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
        return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
    }
    if (!constantTimeEqual(request.headers.get('x-cron-secret') ?? '', secret)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
        const released = await sweepExpiredPromoHolds();
        return NextResponse.json({ ok: true, released });
    } catch (error) {
        console.error('cron promo-holds failed:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
