import { NextResponse } from 'next/server';
import { settleAssignedBatchCredits } from '@/lib/assigned-batch-credits';
import { constantTimeEqual } from '@/lib/constant-time';

export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET;
    if (!secret) return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
    if (!constantTimeEqual(request.headers.get('x-cron-secret') ?? '', secret)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    try {
        return NextResponse.json({ ok: true, ...await settleAssignedBatchCredits() });
    } catch (error) {
        console.error('cron assigned-batch-credits failed:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
