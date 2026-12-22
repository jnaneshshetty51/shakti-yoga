import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { sendDailyClassEmails } from '@/lib/class-notifications';

export const dynamic = 'force-dynamic';

const digest = (s: string) => createHash('sha256').update(s).digest();

/** GET /api/cron/daily-class-email — run by the Worker cron. Needs x-cron-secret. */
export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET;
    if (!secret) return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
    if (!timingSafeEqual(digest(request.headers.get('x-cron-secret') ?? ''), digest(secret))) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    try {
        return NextResponse.json({ ok: true, ...(await sendDailyClassEmails()) });
    } catch (error) {
        console.error('cron daily-class-email failed:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
