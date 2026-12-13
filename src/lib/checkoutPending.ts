import { prisma } from '@/lib/prisma';
import { getPlan, isPlanKey } from '@/lib/pricing';
import { confirmAndActivate } from '@/lib/checkoutConfirm';
import { fetchOrder, fetchOrderPayments, fetchSubscription } from '@/lib/razorpay';
import type { Payment } from '@/generated/prisma/client';

/**
 * The two halves of an unfinished checkout: re-offering the *same* Razorpay object
 * instead of a fresh one, and settling a payment the browser never reported.
 * Both are server-side only — nothing here trusts a client-claimed payment.
 */

const CHECKOUT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type PendingCheckout = {
    id: string;
    planKey: string | null;
    planName: string;
    amount: number;
    currency: string;
    status: string;
    createdAt: string;
    mode: 'subscription' | 'order';
    orderId: string | null;
    subscriptionId: string | null;
};


function pendingWhere(userId: string) {
    return {
        userId,
        status: 'CREATED' as const,
        createdAt: { gt: new Date(Date.now() - CHECKOUT_WINDOW_MS) },
    };
}

export function describePending(p: Payment): PendingCheckout {
    const plan = p.planKey && isPlanKey(p.planKey) ? getPlan(p.planKey) : null;
    return {
        id: p.id,
        planKey: p.planKey,
        planName: plan?.name ?? 'Membership',
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        createdAt: p.createdAt.toISOString(),
        mode: p.providerSubscriptionId ? 'subscription' : 'order',
        orderId: p.providerOrderId,
        subscriptionId: p.providerSubscriptionId,
    };
}

export type ReusableCheckout =
    | { kind: 'order'; orderId: string; amount: number; currency: string; payment: Payment }
    | { kind: 'subscription'; subscriptionId: string; payment: Payment };

/**
 * The gateway object behind this customer's own unfinished checkout, so a retry or
 * a page refresh resumes it instead of minting another one. A Razorpay subscription
 * left in `created` can still be authorised and billed later, so every abandoned
 * click used to strand another auto-charging subscription (and another CREATED row)
 * against the same plan. Only a never-authorised object is ever handed back.
 */
export async function findReusableCheckout(
    userId: string,
    planKey: string,
    currency: string,
    amount: number,
): Promise<ReusableCheckout | null> {
    const recent = await prisma.payment.findMany({
        where: { ...pendingWhere(userId), planKey, currency, amount },
        orderBy: { createdAt: 'desc' },
        take: 3,
    });

    for (const payment of recent) {
        if (payment.providerOrderId) {
            const order = await fetchOrder(payment.providerOrderId).catch(() => null);
            if (order?.status === 'created') {
                return { kind: 'order', orderId: order.id, amount: Math.round(amount * 100), currency, payment };
            }
        }
        if (payment.providerSubscriptionId) {
            const sub = await fetchSubscription(payment.providerSubscriptionId).catch(() => null);
            if (sub?.status === 'created') return { kind: 'subscription', subscriptionId: sub.id, payment };
        }
    }
    return null;
}

export type ReconcileResult = { id: string; status: string; detail?: string };

/**
 * Re-check this customer's unfinished payments against Razorpay and settle any that
 * were actually captured. Covers the tab-closed-mid-payment case: the money is real,
 * but the checkout callback (and sometimes the webhook) never ran, which would leave
 * a paid membership switched off.
 *
 * A one-time order is fully confirmable here (Razorpay lists the payments for it).
 * A subscription authorisation without a payment id is not, so it is reported as
 * awaiting the webhook rather than activated on a guess.
 */
export async function reconcilePendingPayments(userId: string): Promise<{
    results: ReconcileResult[];
    payments: PendingCheckout[];
}> {
    const pending = await prisma.payment.findMany({
        where: pendingWhere(userId),
        orderBy: { createdAt: 'desc' },
        take: 5,
    });

    const results: ReconcileResult[] = [];

    for (const p of pending) {
        if (p.providerOrderId) {
            const list = await fetchOrderPayments(p.providerOrderId).catch((err) => {
                console.warn('[checkout] order lookup failed', p.providerOrderId, err instanceof Error ? err.message : err);
                return null;
            });
            const captured = list?.items?.find((x) => x.status === 'captured' || x.status === 'authorized');
            if (captured) {
                const outcome = await confirmAndActivate({
                    userId: p.userId,
                    paymentRecord: p,
                    razorpayPaymentId: captured.id,
                    recurring: false,
                    // No browser is making this call: writing a session cookie here
                    // would mint a phantom session for the customer.
                    skipCookie: true,
                });
                results.push(outcome.ok
                    ? { id: p.id, status: 'PAID' }
                    : { id: p.id, status: 'UNCONFIRMED', detail: outcome.error });
                continue;
            }
            const failed = list?.items?.find((x) => x.status === 'failed');
            if (failed) {
                await prisma.payment.update({
                    where: { id: p.id },
                    data: { status: 'FAILED', providerPaymentId: failed.id },
                });
                results.push({ id: p.id, status: 'FAILED', detail: failed.error_description ?? undefined });
            } else {
                results.push({ id: p.id, status: 'CREATED' });
            }
            continue;
        }

        if (p.providerSubscriptionId) {
            const sub = await fetchSubscription(p.providerSubscriptionId).catch(() => null);
            results.push({
                id: p.id,
                status: sub && (sub.status === 'active' || sub.status === 'authenticated')
                    ? 'AUTHORISED_AWAITING_WEBHOOK'
                    : 'CREATED',
            });
            continue;
        }

        // No gateway reference at all: the create request died before Razorpay saw
        // it. Nothing to reconcile, so it stays visible as pending.
        results.push({ id: p.id, status: 'CREATED' });
    }

    return { results, payments: pending.map(describePending) };
}
