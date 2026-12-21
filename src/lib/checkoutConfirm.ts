import { prisma } from '@/lib/prisma';
import { PLANS, formatPrice, getPlan, regionFor } from '@/lib/pricing';
import { fetchPayment } from '@/lib/razorpay';
import { mapDatabaseRole } from '@/lib/auth';
import { activatePlan, SubscriptionProviderConflictError } from '@/lib/subscription';
import { issueInvoiceForPayment } from '@/lib/invoice';
import { sendEmail, emailLayout } from '@/lib/email';
import { recordEvent, recordRevenue } from '@/lib/analytics';
import { posthogCapture, posthogIdentify } from '@/lib/posthog';
import { markReferralConverted, consumeCheckoutDiscount } from '@/lib/referral';
import { markLeadConverted } from '@/lib/leads';
import { releasePromoHold, settlePromoForPayment } from '@/lib/promo';
import type { PlanType, Payment } from '@/generated/prisma/client';

export function planForPayment(p: Payment) {
    if (p.planKey) return getPlan(p.planKey);
    return Object.values(PLANS).find((x) => x.dbPlanType === (p.planType as PlanType)) ?? PLANS.everyday;
}

/**
 * Shared "a Razorpay payment has been confirmed" path — cross-checks the
 * amount with Razorpay, marks the Payment PAID, activates the plan, and
 * fires the usual analytics/referral/email side effects. Used by both the
 * client-driven /api/checkout/verify call and the Razorpay webhook, so a
 * payment that completes without the client ever calling verify (browser
 * closed, network drop) still gets reconciled server-side.
 */
export async function confirmAndActivate(params: {
    userId: string;
    paymentRecord: Payment;
    razorpayPaymentId: string;
    razorpaySignature?: string;
    recurring: boolean;
    subscriptionId?: string;
    /** Set by server-initiated confirmations (webhook, reconciliation): there is no
     *  customer browser to receive a session cookie, so none should be minted. */
    skipCookie?: boolean;
}) {
    const { userId, paymentRecord, razorpayPaymentId, razorpaySignature, recurring, subscriptionId, skipCookie } = params;

    // Cross-check with Razorpay that the payment captured the right amount.
    const remote = await fetchPayment(razorpayPaymentId);
    const expectedPaise = Math.round(paymentRecord.amount * 100);
    if ((remote.status !== 'captured' && remote.status !== 'authorized') || remote.amount !== expectedPaise) {
        await prisma.payment.update({
            where: { id: paymentRecord.id },
            data: { status: 'FAILED', providerPaymentId: razorpayPaymentId },
        });
        // The money never arrived at the price we quoted, so the promo slot goes back.
        await releasePromoHold({ paymentId: paymentRecord.id });
        return { ok: false as const, status: 400, error: 'Payment could not be confirmed.' };
    }

    // Claim atomically — this function is called from both the client's
    // /api/checkout/verify request and the Razorpay webhook for the same
    // payment by design (see the docstring above), and neither caller's own
    // `status === 'PAID'` pre-check is race-safe against the other arriving at
    // nearly the same instant. Everything below (plan activation incl. credit
    // grants, referral/lead conversion, invoicing, emails) must run exactly
    // once per payment, so whichever call loses this race exits immediately
    // instead of re-running those side effects a second time.
    const claim = await prisma.payment.updateMany({
        where: { id: paymentRecord.id, status: { not: 'PAID' } },
        data: { status: 'PAID', providerPaymentId: razorpayPaymentId, providerSignature: razorpaySignature ?? null },
    });
    if (claim.count === 0) {
        const already = await prisma.user.findUnique({ where: { id: userId } });
        if (!already) return { ok: false as const, status: 404, error: 'User not found.' };
        return {
            ok: true as const,
            user: { id: already.id, name: already.name, email: already.email, role: mapDatabaseRole(already.role) },
        };
    }
    // The payment is confirmed regardless of what follows, so a failed receipt or
    // email must be visible in the logs rather than swallowed — /api/billing/invoice
    // re-issues on demand, but only if anyone notices it didn't happen.
    void issueInvoiceForPayment(paymentRecord.id).catch((err) => {
        console.error(`[checkout] invoice failed for payment ${paymentRecord.id}`, err);
    });

    // Finalise the promo here, not in the browser callback: this is the one place
    // every confirmation funnels through (client verify, webhook, reconciliation),
    // and by now the amount has been cross-checked against Razorpay's own record.
    // Idempotent by paymentId, so the webhook and verify racing each other still
    // write one redemption.
    const promo = await settlePromoForPayment({
        paymentId: paymentRecord.id,
        planKey: paymentRecord.planKey,
        planType: paymentRecord.planType,
    }).catch((err) => {
        console.error(`[checkout] promo settle failed for payment ${paymentRecord.id}`, err);
        return null;
    });

    const plan = planForPayment(paymentRecord);
    const region = regionFor(paymentRecord.currency);
    let activation;
    try {
        activation = await activatePlan(userId, plan, {
            recurring, subscriptionId, region, skipCookie,
            amount: paymentRecord.amount, currency: paymentRecord.currency,
            batchId: paymentRecord.batchId ?? undefined,
        });
    } catch (err) {
        if (err instanceof SubscriptionProviderConflictError) {
            // Razorpay already captured this money — that's real and stays
            // recorded as PAID above (with its invoice). What's refused is
            // silently overwriting the member's other live subscription's
            // billing id. This needs a human to reconcile (likely: cancel the
            // other provider's subscription, or refund this payment), so
            // surface it clearly rather than guessing which side should win.
            console.error(`[checkout] provider conflict for user ${userId}: ${err.message} (payment ${paymentRecord.id} stays PAID, unreconciled)`);
            return { ok: false as const, status: 409, error: `${err.message} Contact support to reconcile — your payment was received.` };
        }
        throw err;
    }
    const { user, mappedRole } = activation;

    // Spend any referral wallet credit / one-time referee discount this order carried,
    // then (for a real first payment) reward the referrer.
    if (paymentRecord.creditApplied > 0 || paymentRecord.refereeDiscountApplied > 0) {
        await consumeCheckoutDiscount(userId, {
            creditApplied: paymentRecord.creditApplied,
            refereeDiscountApplied: paymentRecord.refereeDiscountApplied,
        }, paymentRecord.id).catch(() => {});
    }

    recordEvent('SUBSCRIPTION', { userId, metadata: { plan: plan.key, recurring } });
    posthogCapture(userId, 'subscription_started', { plan: plan.key, billing: 'razorpay', recurring, amount: paymentRecord.amount });
    posthogIdentify(userId, { plan: plan.key, role: mappedRole, subscribed_at: new Date().toISOString() });
    if (plan.interval !== 'trial') {
        void markReferralConverted(userId, paymentRecord.planType).catch(() => {});
        void markLeadConverted(userId, paymentRecord.planType).catch(() => {});
    }
    recordRevenue({
        userId,
        amount: paymentRecord.amount,
        currency: paymentRecord.currency,
        planType: paymentRecord.planType,
        providerId: razorpayPaymentId,
    });

    // Every discount this order carried, read off the Payment row rather than
    // re-derived from campaigns: what was given at quote time is what gets said here,
    // even if the promo is renamed or retuned before the email is written.
    const saved = [
        promo?.applied && promo.code ? `promo code ${promo.code} (−${formatPrice(promo.discountMajor, paymentRecord.currency)})` : null,
        paymentRecord.creditApplied > 0 ? `referral credit (−${formatPrice(paymentRecord.creditApplied, paymentRecord.currency)})` : null,
        paymentRecord.refereeDiscountApplied > 0 ? `referral discount (−${formatPrice(paymentRecord.refereeDiscountApplied, paymentRecord.currency)})` : null,
    ].filter(Boolean);
    const promoLine = saved.length
        ? `<p style="color:#5b6157">Applied to this order: ${saved.join(', ')}.</p>`
        : '';

    sendEmail({
        to: user.email,
        subject: `Payment received — ${plan.name}`,
        html: emailLayout(
            `<p>Hi ${user.name.split(' ')[0] || 'there'},</p>
             <p>We've received your payment of <strong>${formatPrice(paymentRecord.amount, paymentRecord.currency)}</strong> for the ${plan.name} plan${recurring ? ` (renews ${plan.interval === 'annual' ? 'yearly' : 'monthly'})` : ''}.</p>
             ${promoLine}
             <p>Payment reference: <code>${razorpayPaymentId}</code></p>
             <p>Your membership is active. Namaste 🙏</p>`,
        ),
    }).catch((err) => {
        console.error(`[checkout] confirmation email failed for user ${userId}`, err);
    });

    return { ok: true as const, user: { id: user.id, name: user.name, email: user.email, role: mappedRole } };
}
