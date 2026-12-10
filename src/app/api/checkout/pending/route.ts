import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import { isRazorpayConfigured } from '@/lib/razorpay';
import { describePending, reconcilePendingPayments } from '@/lib/checkoutPending';

export const dynamic = 'force-dynamic';

const WINDOW_MS = 24 * 60 * 60 * 1000;

/** Unfinished checkouts for this customer, so the UI can offer "resume payment". */
export async function GET() {
    const payload = await getSession();
    if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    try {
        const payments = await prisma.payment.findMany({
            where: {
                userId: payload.id,
                status: 'CREATED',
                createdAt: { gt: new Date(Date.now() - WINDOW_MS) },
            },
            orderBy: { createdAt: 'desc' },
            take: 5,
        });
        return NextResponse.json(
            { payments: payments.map(describePending) },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Checkout pending error:', error);
        return NextResponse.json({ error: 'Could not load your pending payments.' }, { status: 500 });
    }
}

/**
 * Settle this customer's unfinished payments from the server. Nothing is trusted from
 * the client beyond the session: statuses come from Razorpay's own records, and
 * activation runs through the same confirmation path the webhook uses.
 */
export async function POST() {
    const payload = await getSession();
    if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { allowed } = await rateLimit(`reconcile:${payload.id}`, 20, 60 * 1000);
    if (!allowed) return NextResponse.json({ error: 'Too many attempts. Try again shortly.' }, { status: 429 });

    if (!isRazorpayConfigured()) {
        return NextResponse.json({ reconciled: [], payments: [] });
    }

    try {
        const { results, payments } = await reconcilePendingPayments(payload.id);
        return NextResponse.json(
            { reconciled: results, payments },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Checkout reconcile error:', error);
        return NextResponse.json({ error: 'Could not check your payment status.' }, { status: 502 });
    }
}
