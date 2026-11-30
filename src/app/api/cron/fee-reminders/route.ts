import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { sendFeeReminders } from '@/lib/fee-reminders';

export const dynamic = 'force-dynamic';

const digest = (s: string) => createHash('sha256').update(s).digest();

/** GET /api/cron/fee-reminders — same job as scripts/send-fee-reminders.ts. Needs x-cron-secret. */
export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET;
    if (!secret) return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
    if (!timingSafeEqual(digest(request.headers.get('x-cron-secret') ?? ''), digest(secret))) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    try {
        return NextResponse.json({ ok: true, ...(await sendFeeReminders()) });
    } catch (error) {
        console.error('cron fee-reminders failed:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
