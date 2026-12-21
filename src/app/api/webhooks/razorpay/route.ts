import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyWebhookSignature } from '@/lib/razorpay';
import { PLANS, getPlan, regionFor } from '@/lib/pricing';
import { activatePlan, SubscriptionProviderConflictError } from '@/lib/subscription';
import { issueInvoiceForPayment } from '@/lib/invoice';
import { confirmAndActivate } from '@/lib/checkoutConfirm';
import { recordEvent, recordRevenue } from '@/lib/analytics';
import { markReferralConverted } from '@/lib/referral';
import { markLeadConverted } from '@/lib/leads';
import { sendEmail, emailLayout } from '@/lib/email';
import { sendPush } from '@/lib/push';
import { pushTemplates } from '@/lib/push-templates';
import { Prisma, type PlanType } from '@/generated/prisma/client';
import { releasePromoHoldsForPayments } from '@/lib/promo';

function planFrom(planKey: string | null, planType: PlanType | null) {
    if (planKey) return getPlan(planKey);
    return Object.values(PLANS).find((p) => p.dbPlanType === planType) ?? PLANS.everyday;
}

/**
 * Razorpay webhook. Configure at dashboard.razorpay.com > Settings > Webhooks
 * with events: subscription.charged, subscription.cancelled, subscription.halted,
 * subscription.completed. Secret must match RAZORPAY_WEBHOOK_SECRET.
 */
export async function POST(request: Request) {
    const raw = await request.text();
    const signature = request.headers.get('x-razorpay-signature') || '';

    if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
        // Answering 200 here told Razorpay the event was delivered, so nothing
        // retried once the secret was finally configured — every payment in that
        // window silently lost its server-side confirmation. 503 keeps the events
        // queued for retry instead.
        console.error('[razorpay webhook] RAZORPAY_WEBHOOK_SECRET is not configured — cannot verify this event');
        return NextResponse.json({ error: 'webhook secret not configured' }, { status: 503 });
    }

    let valid = false;
    try {
        valid = verifyWebhookSignature(raw, signature);
    } catch {
        valid = false;
    }
    if (!valid) {
        return NextResponse.json({ error: 'invalid signature' }, { status: 400 });
    }

    let event: {
        event: string;
        payload: {
            subscription?: { entity: { id: string; current_end: number | null } };
            payment?: { entity: { id: string; amount: number; currency: string; order_id?: string | null } };
        };
    };
    try {
        event = JSON.parse(raw);
    } catch {
        return NextResponse.json({ error: 'bad json' }, { status: 400 });
    }

    let dedupeKey: string | null = null;
    try {
        const subEntity = event.payload.subscription?.entity;
        const payEntity = event.payload.payment?.entity;

        // One-time order payments (the discounted-checkout path) have no
        // subscription entity at all, so they were previously ignored entirely
        // here — if the client's browser closed before /checkout/verify ran,
        // a real payment stayed CREATED forever with nothing to reconcile it.
        // Handle that case before falling into the subscription-only logic below.
        if (!subEntity && event.event === 'payment.captured' && payEntity?.order_id) {
            const pending = await prisma.payment.findUnique({ where: { providerOrderId: payEntity.order_id } });
            if (pending && pending.status === 'CREATED') {
                const result = await confirmAndActivate({
                    userId: pending.userId,
                    paymentRecord: pending,
                    razorpayPaymentId: payEntity.id,
                    recurring: false,
                    // Razorpay's server-to-server call, not the customer's browser:
                    // no session cookie belongs to this response.
                    skipCookie: true,
                });
                if (!result.ok) {
                    console.error('[razorpay webhook] order payment reconciliation failed', result.error);
                }
            }
            return NextResponse.json({ ok: true, note: 'order payment handled' });
        }

        if (!subEntity) {
            return NextResponse.json({ ok: true, note: 'no subscription entity' });
        }

        // Resolve the local subscription. It may not exist yet if the user closed
        // the browser before /verify ran — fall back to the pending Payment row
        // that /checkout/subscribe wrote, so the webhook alone can activate.
        const subscription = await prisma.subscription.findFirst({
            where: { billingProviderId: subEntity.id },
            include: { user: true },
        });

        let userId = subscription?.userId ?? null;
        let planType: PlanType | null = subscription?.planType ?? null;
        let planKey: string | null = subscription?.planKey ?? null;
        let pendingBatchId: string | null = null;

        const pendingSubPayment = await prisma.payment.findFirst({
            where: { providerSubscriptionId: subEntity.id },
            orderBy: { createdAt: 'desc' },
        });
        if (pendingSubPayment) {
            pendingBatchId = pendingSubPayment.batchId;
            if (!subscription) {
                userId = pendingSubPayment.userId;
                planType = pendingSubPayment.planType;
                planKey = pendingSubPayment.planKey;
            }
        }

        if (!userId || !planType) {
            return NextResponse.json({ ok: true, note: 'no local user for this subscription' });
        }
        const plan = planFrom(planKey, planType);
        const region = regionFor(payEntity?.currency ?? subscription?.currency);

        // Idempotency: subscription.charged already dedupes on
        // Payment.providerPaymentId (@unique), but the other event types have
        // no other guard — without this, every Razorpay retry of
        // cancelled/halted/completed/pending/payment.failed re-sends the
        // email/push and re-fires analytics.
        dedupeKey = `${event.event}:${subEntity.id}:${payEntity?.id ?? 'none'}`;
        try {
            await prisma.processedWebhookEvent.create({
                data: { provider: 'razorpay', eventId: dedupeKey, eventType: event.event },
            });
        } catch (e) {
            if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
                return NextResponse.json({ ok: true, note: 'duplicate' });
            }
            throw e;
        }

        switch (event.event) {
            case 'subscription.charged': {
                if (payEntity) {
                    // Idempotent on providerPaymentId (@unique).
                    const existing = await prisma.payment.findUnique({
                        where: { providerPaymentId: payEntity.id },
                    });
                    if (existing) {
                        return NextResponse.json({ ok: true, note: 'duplicate charge' });
                    }
                    // /checkout/subscribe left a CREATED row carrying this subscription id
                    // when the customer closed the tab before the callback. Mark that row
                    // paid instead of filing a second Payment for the same charge (which
                    // would also lose the planKey and the referral discount it recorded).
                    const chargedMajor = payEntity.amount / 100;
                    const pending = await prisma.payment.findFirst({
                        where: { userId, providerSubscriptionId: subEntity.id, status: 'CREATED' },
                        orderBy: { createdAt: 'desc' },
                    });
                    let invoicePaymentId: string | null = null;
                    if (pending && Math.abs(pending.amount - chargedMajor) < 0.01) {
                        const claim = await prisma.payment.updateMany({
                            where: { id: pending.id, status: 'CREATED' },
                            data: { status: 'PAID', providerPaymentId: payEntity.id, providerOrderId: payEntity.order_id ?? null },
                        });
                        if (claim.count > 0) invoicePaymentId = pending.id;
                    } else {
                        // A renewal at a different amount (or no checkout row at all)
                        // is genuinely its own charge.
                        try {
                            const created = await prisma.payment.create({
                                data: {
                                    userId,
                                    planType,
                                    ...(planKey ? { planKey } : {}),
                                    amount: chargedMajor,
                                    currency: payEntity.currency,
                                    status: 'PAID',
                                    provider: 'razorpay',
                                    providerSubscriptionId: subEntity.id,
                                    providerPaymentId: payEntity.id,
                                    providerOrderId: payEntity.order_id ?? null,
                                },
                            });
                            invoicePaymentId = created.id;
                        } catch (e) {
                            // Racing client /verify won — that row is already paid.
                            if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
                                return NextResponse.json({ ok: true, note: 'duplicate charge' });
                            }
                            throw e;
                        }
                    }
                    if (invoicePaymentId) {
                        void issueInvoiceForPayment(invoicePaymentId).catch((err) => {
                            console.error('[razorpay webhook] invoice failed', invoicePaymentId, err);
                        });
                    }
                }

                const renewalDate = subEntity.current_end
                    ? new Date(subEntity.current_end * 1000)
                    : (() => { const d = new Date(); d.setDate(d.getDate() + 30); return d; })();

                const firstActivation = !subscription;
                // A scheduled downgrade (e.g. Everyday → Starter) takes effect on
                // this renewal: swap in the pending plan and clear the marker.
                const effectivePlan =
                    subscription?.pendingPlanKey ? getPlan(subscription.pendingPlanKey) : plan;
                // activatePlan upserts the Subscription, sets role + billingProviderId,
                // and tops up credits — the same idempotent path /verify uses.
                try {
                    await activatePlan(userId, effectivePlan, {
                        recurring: true,
                        subscriptionId: subEntity.id,
                        renewalDate,
                        region,
                        ...(pendingBatchId ? { batchId: pendingBatchId } : {}),
                        ...(payEntity ? { amount: payEntity.amount / 100, currency: payEntity.currency } : {}),
                    });
                } catch (err) {
                    if (err instanceof SubscriptionProviderConflictError) {
                        // The Payment row above (if any) already recorded the charge —
                        // refusing here only blocks overwriting the user's other live
                        // subscription's billing id. Needs a human to reconcile; don't
                        // let Razorpay retry a conflict that won't resolve itself.
                        console.error(`[razorpay webhook] provider conflict for user ${userId}: ${err.message}`);
                        return NextResponse.json({ ok: true, note: 'provider conflict — not applied' });
                    }
                    throw err;
                }
                if (subscription?.pendingPlanKey) {
                    await prisma.subscription.update({
                        where: { id: subscription.id },
                        data: { pendingPlanKey: null },
                    });
                }

                recordEvent(firstActivation ? 'SUBSCRIPTION' : 'SUBSCRIPTION_RENEWED', {
                    userId,
                    metadata: { plan: planType },
                });
                if (firstActivation && planType !== 'TRIAL') {
                    void markReferralConverted(userId, planType).catch(() => {});
                    void markLeadConverted(userId, planType).catch(() => {});
                }
                if (!firstActivation) {
                    sendPush(userId, pushTemplates.membershipRenewed(effectivePlan.name)).catch(() => {});
                }
                if (payEntity) {
                    recordRevenue({
                        userId,
                        amount: payEntity.amount / 100,
                        currency: payEntity.currency,
                        planType,
                        providerId: payEntity.id,
                    });
                }
                break;
            }

            case 'subscription.cancelled':
            case 'subscription.halted':
            case 'subscription.completed': {
                if (subscription) {
                    await prisma.subscription.update({
                        where: { id: subscription.id },
                        data: { status: 'CANCELLED' },
                    });
                }
                recordEvent('SUBSCRIPTION_CANCELLED', { userId, metadata: { reason: event.event } });
                break;
            }

            case 'subscription.pending':
            case 'payment.failed': {
                if (payEntity) {
                    // Release any promo hold on the attempt(s) that just failed, in the
                    // same breath as marking them FAILED: `updateMany` reports how many
                    // rows moved, not which ones, so the ids are read first and the
                    // release stays conditional on RESERVED (a replay is a no-op).
                    const attempts = await prisma.payment.findMany({
                        where: { providerSubscriptionId: subEntity.id, status: 'CREATED' },
                        select: { id: true },
                    });
                    if (attempts.length) {
                        await prisma.payment.updateMany({
                            where: { id: { in: attempts.map((a) => a.id) }, status: 'CREATED' },
                            data: { status: 'FAILED', providerPaymentId: payEntity.id },
                        });
                        await releasePromoHoldsForPayments(attempts.map((a) => a.id)).catch(() => { });
                    }
                }
                recordEvent('PAYMENT_FAILED', { userId, metadata: { plan: planType } });
                sendPush(userId, pushTemplates.paymentFailed()).catch(() => {});
                const u = subscription?.user ?? (await prisma.user.findUnique({ where: { id: userId } }));
                if (u) {
                    sendEmail({
                        to: u.email,
                        subject: 'Your Shakti Yoga payment could not be processed',
                        html: emailLayout(
                            `<p>Hi ${u.name.split(' ')[0] || 'there'},</p>
                             <p>We weren't able to charge your card for the ${plan.name} plan. Razorpay will retry automatically over the next few days.</p>
                             <p>To avoid any interruption, update your payment method from your billing page.</p>`,
                        ),
                    }).catch(() => { });
                }
                break;
            }
        }

        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error('[razorpay webhook] handler error', error);
        // Release the claim so Razorpay's retry can reprocess once the
        // transient failure clears, and return 500 (not a swallowed 200) so
        // Razorpay's own retry mechanism actually fires — a charge that
        // failed to activate here previously had no recovery path at all.
        if (dedupeKey) {
            await prisma.processedWebhookEvent
                .deleteMany({ where: { provider: 'razorpay', eventId: dedupeKey } })
                .catch(() => {});
        }
        return NextResponse.json({ error: 'Handler error' }, { status: 500 });
    }
}
