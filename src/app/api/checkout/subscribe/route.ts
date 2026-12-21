import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { isPlanKey, priceFor, regionFor, LADDER, type PlanConfig, type Region } from '@/lib/pricing';
import { resolvedPlan } from '@/lib/plans';
import {
    createRecurringPlan,
    createSubscription,
    createOrder,
    getPublicKeyId,
    isRazorpayConfigured,
} from '@/lib/razorpay';
import { findReusableCheckout } from '@/lib/checkoutPending';
import { validateBatchForPlan } from '@/lib/batches';
import { activatePlan, SubscriptionProviderConflictError } from '@/lib/subscription';
import { previewCheckoutDiscount, consumeCheckoutDiscount, markReferralConverted } from '@/lib/referral';
import { readJson, ValidationError, handleValidationError } from '@/lib/validation';
import { recordEvent } from '@/lib/analytics';
import {
    attachPromoReservation,
    normalizeCode,
    promoCustomerMessage,
    quotePromoCode,
    releasePromoHold,
    reservePromo,
    settlePromoForPayment,
    type PromoQuote,
} from '@/lib/promo';

const KEYS = ['trial', ...LADDER] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Reuse a Razorpay plan per (planKey, region); create + cache on first use. */
async function getOrCreatePlanId(plan: PlanConfig, region: Region): Promise<string> {
    const price = priceFor(plan, region);
    const settingKey = `razorpay_plan_${plan.key}_${price.currency}_${price.amount}`;
    const cached = await prisma.setting.findUnique({ where: { key: settingKey } });
    if (cached) return cached.value;

    const created = await createRecurringPlan({
        amountMajor: price.amount,
        currency: price.currency,
        name: plan.name,
        period: plan.interval === 'annual' ? 'yearly' : 'monthly',
    });
    await prisma.setting.create({ data: { key: settingKey, value: created.id } });
    return created.id;
}

export async function POST(request: Request) {
    try {
        const payload = await getSession();
        if (!payload) return NextResponse.json({ error: 'Please log in first.' }, { status: 401 });

        const body = await readJson(request);
        const rawKey = String(body.planKey ?? body.planType ?? '');
        const key = (KEYS as readonly string[]).includes(rawKey) ? rawKey : 'everyday';
        const rawBatchId = typeof body.batchId === 'string' ? body.batchId.trim() : '';
        let validatedBatchId: string | undefined;
        if (rawBatchId) {
            const batchCheck = await validateBatchForPlan(rawBatchId, key);
            if (!batchCheck.ok) {
                return NextResponse.json(
                    { error: batchCheck.reason, batchInvalid: true },
                    { status: batchCheck.status },
                );
            }
            validatedBatchId = batchCheck.batch.id;
        }
        const plan = await resolvedPlan(key);
        const region = regionFor(typeof body.region === 'string' ? body.region : payload.email);
        const price = priceFor(plan, region);

        const user = await prisma.user.findUnique({ where: { id: payload.id } });
        if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

        if (user.role === 'SUPER_ADMIN' || user.role === 'STAFF_ADMIN') {
            return NextResponse.json(
                { error: 'You are an Administrator with full platform access. No trial activation needed.' },
                { status: 400 },
            );
        }

        if (plan.interval === 'trial') {
            if (user.trialStartedAt) {
                return NextResponse.json(
                    { error: 'You have already used your free trial. Choose a plan to continue.' },
                    { status: 409 },
                );
            }
            if (user.role === 'MEMBER_EVERYDAY' || user.role === 'MEMBER_THERAPY' || user.role === 'MEMBER_STARTER') {
                return NextResponse.json({ error: 'You already have an active membership.' }, { status: 409 });
            }
            const { mappedRole } = await activatePlan(user.id, plan, {
                region,
                ...(validatedBatchId ? { batchId: validatedBatchId } : {}),
            });
            recordEvent('TRIAL_START', { userId: user.id });

            // Sync CRM Lead to TRIAL stage and log activity
            const linkedLead = await prisma.lead.findFirst({ where: { linkedUserId: user.id } });
            if (linkedLead) {
                await prisma.lead.update({
                    where: { id: linkedLead.id },
                    data: { status: 'TRIAL', trialRequestedAt: new Date() },
                }).catch(() => {});
                await prisma.leadActivity.create({
                    data: {
                        leadId: linkedLead.id,
                        type: 'STATUS_CHANGE',
                        content: 'Claimed Complimentary Free Trial Pass',
                        performedBy: 'system',
                    },
                }).catch(() => {});
            }

            return NextResponse.json({
                free: true,
                user: { id: user.id, name: user.name, email: user.email, role: mappedRole },
            });
        }

        if (!isPlanKey(key)) return NextResponse.json({ error: 'Unknown plan.' }, { status: 400 });

        if (plan.tier === 'therapy' && user.role !== 'MEMBER_THERAPY') {
            const intake = await prisma.therapyIntake.findUnique({ where: { userId: user.id }, select: { status: true } });
            if (intake?.status !== 'RECOMMENDED' && intake?.status !== 'RECOMMENDED_WITH_CONDITIONS') {
                return NextResponse.json({ error: 'A therapist recommendation is required before starting this plan.', assessmentRequired: true }, { status: 403 });
            }
        }

        // Referral: ₹ wallet credit + one-time referee discount (INR only, non-trial).
        const discount = await previewCheckoutDiscount(user.id, price.currency, plan.interval, price.amount);
        const totalDiscount = round2(discount.creditApplied + discount.refereeDiscountApplied);

        // Promo code: quoted here on the server's own price, then held. The browser
        // never supplies an amount, so a tampered body cannot change what is charged.
        const requestedCode = normalizeCode(body.promoCode ?? '');
        let promo: Extract<PromoQuote, { ok: true }> | null = null;
        let reservationId: string | null = null;
        if (requestedCode) {
            const quote = await quotePromoCode({
                code: requestedCode,
                userId: user.id,
                planKey: key,
                planType: plan.dbPlanType,
                currency: price.currency,
                grossAmount: price.amount,
                otherDiscountAmount: totalDiscount,
            });
            if (!quote.ok) {
                return NextResponse.json({ error: quote.message, promoReason: quote.reason }, { status: 400 });
            }
            const held = await reservePromo(quote, user.id, key);
            if (!held.ok) {
                return NextResponse.json(
                    { error: promoCustomerMessage(held.reason), promoReason: held.reason },
                    { status: 400 },
                );
            }
            promo = quote;
            reservationId = held.reservationId;
        }
        const promoDiscount = promo ? round2(promo.discountMinor / 100) : 0;
        const netAmount = Math.max(0, round2(price.amount - totalDiscount - promoDiscount));
        const promoSnapshot = promo
            ? { promoCampaignId: promo.campaignId, promoCode: promo.code, promoDiscountApplied: promoDiscount }
            : {};

        // Fully covered — no gateway call, activate immediately. Either the customer's
        // own referral credit paid for it or a 100% promo code did; both are the same
        // shape downstream: a PAID ₹0 row and a live membership.
        if ((totalDiscount > 0 || promo) && netAmount <= 0) {
            // Atomic, all-or-nothing spend: a parallel checkout may have used the
            // same balance since previewCheckoutDiscount read it.
            const consumed = await consumeCheckoutDiscount(user.id, discount);
            if (!consumed) {
                await releasePromoHold({ reservationId: reservationId ?? undefined });
                return NextResponse.json(
                    { error: 'Your referral credit changed while checking out. Please refresh and try again.' },
                    { status: 409 },
                );
            }
            const freePayment = await prisma.payment.create({
                data: {
                    userId: user.id,
                    planType: plan.dbPlanType,
                    planKey: key,
                    ...(validatedBatchId ? { batchId: validatedBatchId } : {}),
                    amount: 0,
                    currency: price.currency,
                    status: 'PAID',
                    provider: 'razorpay',
                    creditApplied: discount.creditApplied,
                    refereeDiscountApplied: discount.refereeDiscountApplied,
                    ...promoSnapshot,
                },
            });
            // Settle from the hold rather than from the quote: the ledger row is then
            // written the same way whether payment went through the gateway or not.
            const settled = reservationId
                ? await settlePromoForPayment({
                    paymentId: freePayment.id,
                    planKey: key,
                    planType: plan.dbPlanType,
                    reservationId,
                })
                : null;
            const { mappedRole } = await activatePlan(user.id, plan, {
                region,
                amount: 0,
                currency: price.currency,
                ...(validatedBatchId ? { batchId: validatedBatchId } : {}),
            });
            void markReferralConverted(user.id, plan.dbPlanType).catch(() => {});
            return NextResponse.json({
                free: true,
                covered: true,
                user: { id: user.id, name: user.name, email: user.email, role: mappedRole },
                promo: settled?.applied ? { code: settled.code, discount: settled.discountMajor } : null,
            });
        }

        if (!isRazorpayConfigured()) {
            return NextResponse.json(
                { error: 'Payments are not configured yet. Please contact us to activate your membership.' },
                { status: 503 },
            );
        }

        const prefill = { name: user.name, email: user.email, contact: user.phone ?? '' };
        // A promo checkout can never resume an abandoned one: that pending order was
        // created at the undiscounted price, and the hold written just now belongs to
        // this attempt. The old row's hold expires on its own.
        const reusable = promo ? null : await findReusableCheckout(user.id, key, price.currency, netAmount).catch(() => null);
        const paymentBase = {
            userId: user.id,
            planType: plan.dbPlanType,
            planKey: key,
            batchId: validatedBatchId ?? null,
            amount: netAmount,
            currency: price.currency,
            status: 'CREATED' as const,
            provider: 'razorpay',
            creditApplied: discount.creditApplied,
            refereeDiscountApplied: discount.refereeDiscountApplied,
            ...promoSnapshot,
        };

        // A discount that applies to this payment only — referral credit or a promo
        // code — can't ride on an auto-renewing subscription, which would charge full
        // price at renewal. Take the one-time order path instead (renewal is manual).
        if (totalDiscount > 0 || promo) {
            if (reusable?.kind === 'order') {
                if (reusable.payment.batchId !== (validatedBatchId ?? null)) {
                    await prisma.payment.update({
                        where: { id: reusable.payment.id },
                        data: { batchId: validatedBatchId ?? null },
                    });
                }
                return NextResponse.json({
                    mode: 'order',
                    resumed: true,
                    orderId: reusable.orderId,
                    amount: reusable.amount,
                    currency: reusable.currency,
                    keyId: getPublicKeyId(),
                    planName: plan.name,
                    grossAmount: price.amount,
                    discount: {
                        creditApplied: reusable.payment.creditApplied,
                        refereeDiscountApplied: reusable.payment.refereeDiscountApplied,
                    },
                    prefill,
                });
            }
            let order;
            try {
                order = await createOrder({
                    amountMajor: netAmount,
                    currency: price.currency,
                    receipt: `sub_${user.id.slice(0, 8)}_${Date.now()}`,
                    notes: {
                        userId: user.id,
                        planKey: key,
                        region,
                        ...(validatedBatchId ? { batchId: validatedBatchId } : {}),
                        ...(promo ? { promoCode: promo.code } : {}),
                    },
                });
            } catch (err) {
                // The gateway never took the order, so the slot goes straight back.
                await releasePromoHold({ reservationId: reservationId ?? undefined });
                throw err;
            }
            const payment = await prisma.payment.create({ data: { ...paymentBase, providerOrderId: order.id } });
            if (reservationId) {
                const attached = await attachPromoReservation(reservationId, payment.id);
                if (!attached) console.warn('[promo] hold already bound to another payment', reservationId);
            }
            return NextResponse.json({
                mode: 'order',
                orderId: order.id,
                amount: order.amount,
                currency: order.currency,
                keyId: getPublicKeyId(),
                planName: plan.name,
                grossAmount: price.amount,
                discount: { ...discount, promoDiscount },
                promo: promo ? { code: promo.code, discount: promoDiscount } : null,
                prefill,
            });
        }

        // Prefer an auto-renewing subscription; fall back to a one-time order if
        // the Razorpay account has Subscriptions disabled.
        if (reusable?.kind === 'subscription') {
            if (reusable.payment.batchId !== (validatedBatchId ?? null)) {
                await prisma.payment.update({
                    where: { id: reusable.payment.id },
                    data: { batchId: validatedBatchId ?? null },
                });
            }
            return NextResponse.json({
                mode: 'subscription',
                resumed: true,
                subscriptionId: reusable.subscriptionId,
                keyId: getPublicKeyId(),
                planName: plan.name,
                prefill,
            });
        }
        if (reusable?.kind === 'order') {
            if (reusable.payment.batchId !== (validatedBatchId ?? null)) {
                await prisma.payment.update({
                    where: { id: reusable.payment.id },
                    data: { batchId: validatedBatchId ?? null },
                });
            }
            return NextResponse.json({
                mode: 'order',
                resumed: true,
                orderId: reusable.orderId,
                amount: reusable.amount,
                currency: reusable.currency,
                keyId: getPublicKeyId(),
                planName: plan.name,
                prefill,
            });
        }
        try {
            const planId = await getOrCreatePlanId(plan, region);
            const subscription = await createSubscription({
                planId,
                notes: {
                    userId: user.id,
                    planKey: key,
                    region,
                    ...(validatedBatchId ? { batchId: validatedBatchId } : {}),
                },
            });
            await prisma.payment.create({ data: { ...paymentBase, providerSubscriptionId: subscription.id } });
            return NextResponse.json({
                mode: 'subscription',
                subscriptionId: subscription.id,
                keyId: getPublicKeyId(),
                planName: plan.name,
                prefill,
            });
        } catch (subErr) {
            console.warn(
                '[checkout] subscription path unavailable, falling back to one-time order:',
                subErr instanceof Error ? subErr.message : subErr,
            );
            const order = await createOrder({
                amountMajor: price.amount,
                currency: price.currency,
                receipt: `sub_${user.id.slice(0, 8)}_${Date.now()}`,
                notes: {
                    userId: user.id,
                    planKey: key,
                    region,
                    ...(validatedBatchId ? { batchId: validatedBatchId } : {}),
                },
            });
            await prisma.payment.create({ data: { ...paymentBase, providerOrderId: order.id } });
            return NextResponse.json({
                mode: 'order',
                orderId: order.id,
                amount: order.amount,
                currency: order.currency,
                keyId: getPublicKeyId(),
                planName: plan.name,
                prefill,
            });
        }
    } catch (error) {
        if (error instanceof ValidationError) return handleValidationError(error);
        if (error instanceof SubscriptionProviderConflictError) {
            return NextResponse.json({ error: `${error.message} Manage or cancel it first, or contact support.` }, { status: 409 });
        }
        console.error('Checkout subscribe error:', error);
        return NextResponse.json({ error: 'Could not start checkout. Please try again.' }, { status: 500 });
    }
}
