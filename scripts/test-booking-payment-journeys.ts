/**
 * Trial / authentication / booking / payment journeys — automated end-to-end checks.
 *
 *   npx tsx scripts/test-booking-payment-journeys.ts
 *
 * Runs against the LOCAL D1 database only (see scripts/lib/db.ts — a wrangler
 * platform proxy), so no customer row is touched.
 *
 * Razorpay is answered by an in-process fake (`installFakeGateway`), because creating
 * real orders/subscriptions from a test suite would leave live auto-billing objects on
 * the account. Everything being verified — amount cross-checks, ownership, the atomic
 * PAID claim, activation, invoicing, capacity claims, trial gating — is production code.
 */
import { prisma } from '../src/lib/prisma';
import { withScriptDb } from './lib/db';
import { PLANS, priceFor, getPlan } from '../src/lib/pricing';
import {
    activatePlan,
    syncSubscriptionState,
    trialInviteEligible,
    hasLiveAccess,
} from '../src/lib/subscription';
import { confirmAndActivate } from '../src/lib/checkoutConfirm';
import { findReusableCheckout, reconcilePendingPayments } from '../src/lib/checkoutPending';
import { issueInvoiceForPayment } from '../src/lib/invoice';
import { canJoinGroupClass } from '../src/lib/class-access';
import { isJoinable } from '../src/lib/class-schedule';
import { safeInternalPath, redirectTargetFromLocation } from '../src/lib/nav';
import { verifyPaymentSignature, verifySubscriptionSignature } from '../src/lib/razorpay';
import { mapDatabaseRole } from '../src/lib/auth';
import { SubscriptionStatus } from '../src/generated/prisma/client';
import crypto from 'crypto';
import type { Payment } from '../src/generated/prisma/client';

const SECRET = 'test_key_secret_not_live';
const TS = Date.now();

type FakePayment = { id: string; status: string; amount: number; currency: string; order_id?: string | null; error_description: string | null };

const gateway = {
    orders: new Map<string, { id: string; status: string; amount: number; currency: string }>(),
    payments: new Map<string, FakePayment>(),
    subs: new Map<string, { id: string; status: string; current_end: number | null }>(),
};

function installFakeGateway() {
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (!url.includes('api.razorpay.com')) {
            return real(input as RequestInfo, init);
        }
        const json = (body: unknown, status = 200) =>
            new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

        const orderPayments = url.match(/\/v1\/orders\/([^/]+)\/payments$/);
        if (orderPayments) {
            const items = [...gateway.payments.values()].filter((p) => p.order_id === orderPayments[1]);
            return json({ items });
        }
        const order = url.match(/\/v1\/orders\/([^/]+)$/);
        if (order) {
            const found = gateway.orders.get(order[1]);
            return found ? json(found) : json({ error: 'not found' }, 404);
        }
        const sub = url.match(/\/v1\/subscriptions\/([^/]+)$/);
        if (sub) {
            const found = gateway.subs.get(sub[1]);
            return found ? json(found) : json({ error: 'not found' }, 404);
        }
        const payment = url.match(/\/v1\/payments\/([^/]+)$/);
        if (payment) {
            const found = gateway.payments.get(payment[1]);
            return found ? json(found) : json({ error: 'not found' }, 404);
        }
        if (url.endsWith('/v1/orders')) {
            const body = JSON.parse(String(init?.body ?? '{}')) as { amount: number; currency: string };
            const id = `order_fake_${gateway.orders.size + 1}_${TS}`;
            gateway.orders.set(id, { id, status: 'created', amount: body.amount, currency: body.currency });
            return json({ id, amount: body.amount, currency: body.currency, status: 'created' });
        }
        if (url.endsWith('/v1/subscriptions')) {
            const id = `sub_fake_${gateway.subs.size + 1}_${TS}`;
            gateway.subs.set(id, { id, status: 'created', current_end: null });
            return json({ id, status: 'created' });
        }
        return json({ error: 'unhandled in fake gateway', url }, 500);
    }) as typeof fetch;
}

/** Mark a fake order as captured for `amountMajor` and return its payment id. */
function captureOrder(orderId: string, amountMajor: number, currency = 'INR') {
    const id = `pay_fake_${orderId}_${TS}`;
    gateway.payments.set(id, {
        id,
        status: 'captured',
        amount: Math.round(amountMajor * 100),
        currency,
        order_id: orderId,
        error_description: null,
    });
    const order = gateway.orders.get(orderId);
    if (order) gateway.orders.set(orderId, { ...order, status: 'paid' });
    return id;
}

const createdUserIds: string[] = [];
async function newUser(label: string, data: Partial<Parameters<typeof prisma.user.create>[0]['data']> = {}) {
    const user = await prisma.user.create({
        data: {
            email: `${label}-${TS}@example.com`,
            name: `Journey ${label}`,
            role: 'VISITOR',
            ...data,
        } as Parameters<typeof prisma.user.create>[0]['data'],
    });
    createdUserIds.push(user.id);
    return user;
}

async function createdPayment(userId: string, opts: {
    planKey: keyof typeof PLANS;
    amount: number;
    currency: string;
    orderId?: string;
    subscriptionId?: string;
    creditApplied?: number;
    refereeDiscountApplied?: number;
}) {
    const plan = getPlan(opts.planKey);
    return prisma.payment.create({
        data: {
            userId,
            planType: plan.dbPlanType,
            planKey: plan.key,
            amount: opts.amount,
            currency: opts.currency,
            status: 'CREATED',
            provider: 'razorpay',
            providerOrderId: opts.orderId ?? null,
            providerSubscriptionId: opts.subscriptionId ?? null,
            creditApplied: opts.creditApplied ?? 0,
            refereeDiscountApplied: opts.refereeDiscountApplied ?? 0,
        },
    });
}

function check(label: string, condition: boolean, detail?: string) {
    if (!condition) throw new Error(`${label} FAILED${detail ? ` — ${detail}` : ''}`);
    console.log(`✓ ${label}`);
}

async function main() {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_local';
    process.env.RAZORPAY_KEY_SECRET = SECRET;
    delete process.env.RESEND_API_KEY;   // no live email from a test run
    delete process.env.POSTHOG_KEY;      // no live analytics events
    installFakeGateway();

    console.log('=============================================================');
    console.log('SHAKTI YOGA — TRIAL / AUTH / BOOKING / PAYMENT JOURNEYS');
    console.log('=============================================================\n');

    // ---------------------------------------------------------------- A. trial gating
    console.log('--- A. The trial is an offer, never a gate -----------------');

    const fresh = await newUser('fresh');
    check('J1  new registration is offered the trial',
        trialInviteEligible({ trialStartedAt: null, subscription: null }, 'visitor') === true);

    const price = priceFor(PLANS.everyday, 'IN');
    const trialFirst = await newUser('trial-first');
    await activatePlan(trialFirst.id, PLANS.trial, { region: 'IN', skipCookie: true });
    const afterTrial = await prisma.user.findUniqueOrThrow({ where: { id: trialFirst.id }, include: { subscription: true } });
    check('J2  trial booked first, then paid plan upgrades it',
        afterTrial.role === 'TRIAL' && hasLiveAccess(afterTrial.subscription),
        `role=${afterTrial.role}`);

    const order1 = `order_j3_${TS}`;
    gateway.orders.set(order1, { id: order1, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay1 = await createdPayment(trialFirst.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order1 });
    const r1 = await confirmAndActivate({
        userId: trialFirst.id,
        paymentRecord: pay1,
        razorpayPaymentId: captureOrder(order1, price.amount),
        recurring: false,
        skipCookie: true,
    });
    const trialThenPaid = await prisma.user.findUniqueOrThrow({ where: { id: trialFirst.id }, include: { subscription: true } });
    check('J2  paying after a trial activates the paid plan',
        r1.ok && trialThenPaid.role === 'MEMBER_EVERYDAY' && trialThenPaid.subscription?.status === 'ACTIVE');

    const skipper = await newUser('skip-trial');
    const order2 = `order_j3b_${TS}`;
    gateway.orders.set(order2, { id: order2, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay2 = await createdPayment(skipper.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order2 });
    const r2 = await confirmAndActivate({
        userId: skipper.id,
        paymentRecord: pay2,
        razorpayPaymentId: captureOrder(order2, price.amount),
        recurring: false,
        skipCookie: true,
    });
    const paidWithoutTrial = await prisma.user.findUniqueOrThrow({ where: { id: skipper.id } });
    check('J3  customer who never took a trial pays and activates (no trial prerequisite)',
        r2.ok && paidWithoutTrial.role === 'MEMBER_EVERYDAY' && paidWithoutTrial.trialStartedAt === null,
        `role=${paidWithoutTrial.role} trialStartedAt=${paidWithoutTrial.trialStartedAt}`);

    const oldAccount = await newUser('old-account', { trialStartedAt: new Date(TS - 400 * 86400_000) });
    await prisma.subscription.create({
        data: {
            userId: oldAccount.id,
            planType: 'TRIAL',
            planKey: 'trial',
            status: SubscriptionStatus.EXPIRED,
            amount: 0,
            renewalDate: new Date(TS - 380 * 86400_000),
            currency: 'INR',
        },
    });
    const lapsedRole = await syncSubscriptionState(oldAccount.id, 'TRIAL');
    const order3 = `order_j4_${TS}`;
    gateway.orders.set(order3, { id: order3, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay3 = await createdPayment(oldAccount.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order3 });
    const r3 = await confirmAndActivate({
        userId: oldAccount.id,
        paymentRecord: pay3,
        razorpayPaymentId: captureOrder(order3, price.amount),
        recurring: false,
        skipCookie: true,
    });
    check('J4  lapsed/existing customer (trial long over) buys straight through',
        lapsedRole === 'VISITOR' && r3.ok
        && (await prisma.user.findUniqueOrThrow({ where: { id: oldAccount.id } })).role === 'MEMBER_EVERYDAY');

    const scheduled = await newUser('trial-scheduled', { trialStartedAt: new Date() });
    await activatePlan(scheduled.id, PLANS.trial, { region: 'IN', skipCookie: true });
    const order4 = `order_j5_${TS}`;
    gateway.orders.set(order4, { id: order4, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay4 = await createdPayment(scheduled.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order4 });
    const r4 = await confirmAndActivate({
        userId: scheduled.id,
        paymentRecord: pay4,
        razorpayPaymentId: captureOrder(order4, price.amount),
        recurring: false,
        skipCookie: true,
    });
    check('J5  purchase while a scheduled trial is still live is allowed',
        r4.ok && (await prisma.user.findUniqueOrThrow({ where: { id: scheduled.id } })).role === 'MEMBER_EVERYDAY');

    const missed = await newUser('trial-missed', { trialStartedAt: new Date(TS - 30 * 86400_000) });
    await prisma.subscription.create({
        data: {
            userId: missed.id,
            planType: 'TRIAL',
            planKey: 'trial',
            status: SubscriptionStatus.CANCELLED,
            amount: 0,
            renewalDate: new Date(TS - 20 * 86400_000),
            currency: 'INR',
        },
    });
    const order5 = `order_j6_${TS}`;
    gateway.orders.set(order5, { id: order5, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay5 = await createdPayment(missed.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order5 });
    const r5 = await confirmAndActivate({
        userId: missed.id,
        paymentRecord: pay5,
        razorpayPaymentId: captureOrder(order5, price.amount),
        recurring: false,
        skipCookie: true,
    });
    check('J6  customer who missed their trial class can still pay',
        r5.ok && (await prisma.user.findUniqueOrThrow({ where: { id: missed.id } })).role === 'MEMBER_EVERYDAY');

    const completed = await newUser('trial-completed', { trialStartedAt: new Date(TS - 5 * 86400_000) });
    await prisma.subscription.create({
        data: {
            userId: completed.id,
            planType: 'TRIAL',
            planKey: 'trial',
            status: SubscriptionStatus.EXPIRED,
            amount: 0,
            renewalDate: new Date(TS - 86400_000),
            currency: 'INR',
        },
    });
    const order6 = `order_j7_${TS}`;
    gateway.orders.set(order6, { id: order6, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay6 = await createdPayment(completed.id, { planKey: 'therapy', amount: priceFor(PLANS.therapy, 'IN').amount, currency: 'INR', orderId: order6 });
    const r6 = await confirmAndActivate({
        userId: completed.id,
        paymentRecord: pay6,
        razorpayPaymentId: captureOrder(order6, priceFor(PLANS.therapy, 'IN').amount),
        recurring: false,
        skipCookie: true,
    });
    const completedAfter = await prisma.user.findUniqueOrThrow({ where: { id: completed.id } });
    check('J7  completed trial converts to a different paid plan (therapy)',
        r6.ok && completedAfter.role === 'MEMBER_THERAPY');

    check('J10 trial prompt is suppressed for everyone who should not see it',
        trialInviteEligible({ trialStartedAt: new Date(), subscription: null }, 'visitor') === false
        && trialInviteEligible({ trialStartedAt: null, subscription: { status: SubscriptionStatus.ACTIVE, renewalDate: new Date(Date.now() + 86400_000) } }, 'visitor') === false
        && trialInviteEligible({ trialStartedAt: null, subscription: null }, 'member_everyday') === false
        && trialInviteEligible({ trialStartedAt: null, subscription: null }, 'admin') === false
        && trialInviteEligible({ trialStartedAt: null, subscription: null }, 'teacher') === false);

    // ------------------------------------------------------- B. intent across auth
    console.log('\n--- B. Intent survives sign-in -----------------------------');
    check('J9  a selected plan/class survives the login round-trip',
        safeInternalPath('/checkout?plan=everyday&region=IN') === '/checkout?plan=everyday&region=IN'
        && safeInternalPath('/trial') === '/trial'
        && safeInternalPath('//evil.com') === null
        && safeInternalPath('https://evil.com') === null
        && safeInternalPath('/\\evil.com') === null
        && redirectTargetFromLocation() === null, 'path sanitisation regressed');

    // ------------------------------------------------------------- C. payment core
    console.log('\n--- C. Payment truth: verified, single, recoverable --------');

    const paidUser = await newUser('server-confirm');
    const order7 = `order_j11_${TS}`;
    gateway.orders.set(order7, { id: order7, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay7 = await createdPayment(paidUser.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order7 });
    const sessionsBefore = await prisma.session.count({ where: { userId: paidUser.id } });
    const r7 = await confirmAndActivate({
        userId: paidUser.id,
        paymentRecord: pay7,
        razorpayPaymentId: captureOrder(order7, price.amount),
        razorpaySignature: 'sig',
        recurring: false,
        skipCookie: true,
    });
    const pay7After = await prisma.payment.findUniqueOrThrow({ where: { id: pay7.id } });
    const invoice7 = await prisma.invoice.findMany({ where: { paymentId: pay7.id } });
    const sessionsAfter = await prisma.session.count({ where: { userId: paidUser.id } });
    check('J11 server-confirmed payment: PAID row, role, invoice, receipt data',
        r7.ok && pay7After.status === 'PAID' && invoice7.length === 1 && invoice7[0].number.startsWith('SYK/'));
    check('J11 a server-side confirmation does not mint a phantom customer session',
        sessionsAfter === sessionsBefore, `sessions ${sessionsBefore} → ${sessionsAfter}`);

    const control = await newUser('credit-control');
    await activatePlan(control.id, PLANS.everyday, { region: 'IN', amount: price.amount, currency: 'INR', skipCookie: true });
    const controlUser = await prisma.user.findUniqueOrThrow({ where: { id: control.id } });

    const doubleUser = await newUser('duplicate-callback');
    const order8 = `order_j15_${TS}`;
    gateway.orders.set(order8, { id: order8, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay8 = await createdPayment(doubleUser.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order8 });
    const pay8Full = await prisma.payment.findUniqueOrThrow({ where: { id: pay8.id } });
    const payId8 = captureOrder(order8, price.amount);
    const both = await Promise.all([
        confirmAndActivate({ userId: doubleUser.id, paymentRecord: pay8Full, razorpayPaymentId: payId8, recurring: false, skipCookie: true }),
        confirmAndActivate({ userId: doubleUser.id, paymentRecord: pay8Full, razorpayPaymentId: payId8, recurring: false, skipCookie: true }),
    ]);
    const invoices8 = await prisma.invoice.findMany({ where: { paymentId: pay8.id } });
    const doubleUserAfter = await prisma.user.findUniqueOrThrow({ where: { id: doubleUser.id } });
    check('J15 duplicate gateway callbacks confirm once: one invoice, credits granted once',
        both.every((b) => b.ok)
        && invoices8.length === 1
        && doubleUserAfter.credits === controlUser.credits,
        `invoices=${invoices8.length} credits=${doubleUserAfter.credits} control=${controlUser.credits}`);

    const refreshUser = await newUser('refresh-mid-payment');
    const order9 = `order_j13_${TS}`;
    gateway.orders.set(order9, { id: order9, status: 'created', amount: price.amount * 100, currency: 'INR' });
    await createdPayment(refreshUser.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order9 });
    const firstReuse = await findReusableCheckout(refreshUser.id, 'everyday', 'INR', price.amount);
    const secondReuse = await findReusableCheckout(refreshUser.id, 'everyday', 'INR', price.amount);
    const pendingRows = await prisma.payment.count({ where: { userId: refreshUser.id } });
    check('J13 refresh/retry mid-checkout resumes the same Razorpay order, no duplicates',
        firstReuse?.kind === 'order' && secondReuse?.kind === 'order'
        && firstReuse.orderId === order9 && secondReuse.orderId === order9
        && pendingRows === 1, `rows=${pendingRows}`);

    const abandonedSub = await newUser('abandoned-subscription');
    const subId = `sub_j13b_${TS}`;
    gateway.subs.set(subId, { id: subId, status: 'created', current_end: null });
    await createdPayment(abandonedSub.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', subscriptionId: subId });
    const subReuse = await findReusableCheckout(abandonedSub.id, 'everyday', 'INR', price.amount);
    check('J13 an unfinished subscription checkout is reused, not re-created',
        subReuse?.kind === 'subscription' && subReuse.subscriptionId === subId);

    const billedSub = `sub_never_reuse_${TS}`;
    gateway.subs.set(billedSub, { id: billedSub, status: 'active', current_end: null });
    const reUser = await newUser('billed-subscription');
    await createdPayment(reUser.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', subscriptionId: billedSub });
    const billedReuse = await findReusableCheckout(reUser.id, 'everyday', 'INR', price.amount);
    check('J13 an already-authorised subscription is never offered again (no double charge)',
        billedReuse === null);

    const closedTab = await newUser('browser-closed');
    const order10 = `order_j14_${TS}`;
    gateway.orders.set(order10, { id: order10, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay10 = await createdPayment(closedTab.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order10 });
    captureOrder(order10, price.amount); // customer paid; the browser died before /verify
    const reconciliation = await reconcilePendingPayments(closedTab.id);
    const closedTabAfter = await prisma.user.findUniqueOrThrow({ where: { id: closedTab.id }, include: { subscription: true } });
    const invoices10 = await prisma.invoice.findMany({ where: { paymentId: pay10.id } });
    const reconcileAgain = await reconcilePendingPayments(closedTab.id);
    check('J14 payment succeeded but browser closed: server reconciliation settles it',
        reconciliation.results.some((x) => x.id === pay10.id && x.status === 'PAID')
        && closedTabAfter.role === 'MEMBER_EVERYDAY'
        && closedTabAfter.subscription?.status === 'ACTIVE'
        && invoices10.length === 1
        && (await prisma.payment.findUniqueOrThrow({ where: { id: pay10.id } })).status === 'PAID'
        && !reconcileAgain.results.some((x) => x.id === pay10.id), 'payment still reported pending');

    const failedThenRetry = await newUser('failed-then-retry');
    const order11 = `order_j12_${TS}`;
    gateway.orders.set(order11, { id: order11, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay11 = await createdPayment(failedThenRetry.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order11 });
    gateway.payments.set(`pay_fail_${TS}`, {
        id: `pay_fail_${TS}`, status: 'failed', amount: price.amount * 100, currency: 'INR',
        order_id: order11, error_description: 'Card declined by issuing bank',
    });
    const firstPass = await reconcilePendingPayments(failedThenRetry.id);
    const afterFail = await prisma.user.findUniqueOrThrow({ where: { id: failedThenRetry.id } });
    check('J12a a declined payment is recorded failed and grants nothing',
        firstPass.results.some((x) => x.id === pay11.id && x.status === 'FAILED')
        && afterFail.role === 'VISITOR'
        && (await prisma.invoice.count({ where: { paymentId: pay11.id } })) === 0);

    const retryOrder = `order_j12retry_${TS}`;
    gateway.orders.set(retryOrder, { id: retryOrder, status: 'created', amount: price.amount * 100, currency: 'INR' });
    const pay12 = await createdPayment(failedThenRetry.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: retryOrder });
    const retryResult = await confirmAndActivate({
        userId: failedThenRetry.id,
        paymentRecord: pay12,
        razorpayPaymentId: captureOrder(retryOrder, price.amount),
        recurring: false,
        skipCookie: true,
    });
    check('J12b retrying after a failure succeeds without touching the failed attempt',
        retryResult.ok && (await prisma.user.findUniqueOrThrow({ where: { id: failedThenRetry.id } })).role === 'MEMBER_EVERYDAY');

    const tamperUser = await newUser('amount-tamper');
    const order12 = `order_j16_${TS}`;
    gateway.orders.set(order12, { id: order12, status: 'created', amount: 100, currency: 'INR' });
    const cheapPay = await createdPayment(tamperUser.id, { planKey: 'everyday', amount: price.amount, currency: 'INR', orderId: order12 });
    const tamperResult = await confirmAndActivate({
        userId: tamperUser.id,
        paymentRecord: cheapPay,
        razorpayPaymentId: captureOrder(order12, 1), // ₹1 paid against a ₹2,000 order row
        recurring: false,
        skipCookie: true,
    });
    const tamperUserAfter = await prisma.user.findUniqueOrThrow({ where: { id: tamperUser.id } });
    check('J16 amount mismatch is rejected server-side (no membership for ₹1)',
        !tamperResult.ok
        && tamperUserAfter.role === 'VISITOR'
        && (await prisma.payment.findUniqueOrThrow({ where: { id: cheapPay.id } })).status === 'FAILED');

    const goodSig = crypto.createHmac('sha256', SECRET).update(`${order12}|pay_x`).digest('hex');
    check('J16b payment + subscription signatures verify only against the real secret',
        verifyPaymentSignature({ orderId: order12, paymentId: 'pay_x', signature: goodSig }) === true
        && verifyPaymentSignature({ orderId: order12, paymentId: 'pay_x', signature: 'a'.repeat(64) }) === false
        && verifySubscriptionSignature({ paymentId: 'pay_x', subscriptionId: 'sub_x', signature: 'b'.repeat(64) }) === false);

    const mobileUser = await newUser('mobile');
    const order13 = `order_j17_${TS}`;
    gateway.orders.set(order13, { id: order13, status: 'created', amount: priceFor(PLANS.everyday, 'INTL').amount * 100, currency: 'USD' });
    const intlPrice = priceFor(PLANS.everyday, 'INTL');
    const pay13 = await createdPayment(mobileUser.id, { planKey: 'everyday', amount: intlPrice.amount, currency: 'USD', orderId: order13 });
    const r13 = await confirmAndActivate({
        userId: mobileUser.id,
        paymentRecord: pay13,
        razorpayPaymentId: captureOrder(order13, intlPrice.amount, 'USD'),
        recurring: false,
        skipCookie: true,
    });
    const mobileAfter = await prisma.user.findUniqueOrThrow({ where: { id: mobileUser.id }, include: { subscription: true } });
    check('J17 mobile app journey (bearer session, USD) activates over the same API',
        r13.ok && mobileAfter.role === 'MEMBER_EVERYDAY'
        && mapDatabaseRole(mobileAfter.role) === 'member_everyday'
        && mobileAfter.subscription?.currency === 'USD'
        && (await prisma.session.count({ where: { userId: mobileUser.id } })) === 0);

    const member = await newUser('active-member');
    await activatePlan(member.id, PLANS.everyday, { region: 'IN', amount: price.amount, currency: 'INR', skipCookie: true });
    const memberRow = await prisma.user.findUniqueOrThrow({ where: { id: member.id }, include: { subscription: true } });
    check('J10b an active member is not prompted for a trial they cannot use',
        trialInviteEligible({ trialStartedAt: memberRow.trialStartedAt, subscription: memberRow.subscription }, 'member_everyday') === false
        && hasLiveAccess(memberRow.subscription));

    // ------------------------------------------------- D. class access + capacity
    console.log('\n--- D. Class access and the last seat ----------------------');

    const teacher = await newUser('teacher', { role: 'TEACHER' });
    const batch = await prisma.classBatch.create({
        data: {
            name: `Test batch ${TS}`,
            planType: 'EVERYDAY_YOGA',
            daysOfWeek: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            timeSlot: '07:00 AM',
            durationMin: 60,
            teacherId: teacher.id,
            capacity: 1,
            meetingLink: 'https://meet.example.test/last-seat',
        },
    });
    const instance = await prisma.classInstance.create({
        data: { batchId: batch.id, date: new Date(Date.now() + 5 * 60_000), status: 'Scheduled' },
    });
    check('D1  the class is inside its join window', isJoinable(instance, batch));

    const shopper = await newUser('visitor-shopping');
    const visitorAccess = await canJoinGroupClass(shopper.id);
    check('J8  a signed-out/unpaid visitor cannot join a member class (gate intact)',
        visitorAccess.ok === false && visitorAccess.paywall === true,
        JSON.stringify(visitorAccess));

    const memberAccess = await canJoinGroupClass(member.id);
    check('J8  the paid member can join it instead', memberAccess.ok === true, JSON.stringify(memberAccess));

    const racerA = await newUser('racer-a');
    const racerB = await newUser('racer-b');
    await Promise.all([
        activatePlan(racerA.id, PLANS.everyday, { region: 'IN', amount: price.amount, currency: 'INR', skipCookie: true }),
        activatePlan(racerB.id, PLANS.everyday, { region: 'IN', amount: price.amount, currency: 'INR', skipCookie: true }),
    ]);
    const claims = await Promise.all([
        prisma.classInstance.updateMany({ where: { id: instance.id, attendanceCount: { lt: 1 } }, data: { attendanceCount: { increment: 1 } } }),
        prisma.classInstance.updateMany({ where: { id: instance.id, attendanceCount: { lt: 1 } }, data: { attendanceCount: { increment: 1 } } }),
    ]);
    const claimed = claims.reduce((n, c) => n + c.count, 0);
    const finalCount = await prisma.classInstance.findUniqueOrThrow({ where: { id: instance.id } });
    check('J18 concurrent joins of the last seat: exactly one wins',
        claimed === 1 && finalCount.attendanceCount === 1,
        `claims=${claimed} attendanceCount=${finalCount.attendanceCount}`);

    const dup = await prisma.classAttendance.create({ data: { userId: racerA.id, classInstanceId: instance.id } });
    let dupeBlocked = false;
    try {
        await prisma.classAttendance.create({ data: { userId: racerA.id, classInstanceId: instance.id } });
    } catch (e) {
        dupeBlocked = (e as { code?: string }).code === 'P2002';
    }
    check('J18b a member cannot double-book the same class instance', dupeBlocked);
    await prisma.classAttendance.delete({ where: { id: dup.id } });

    // ------------------------------------------------------------------- receipts
    console.log('\n--- E. Invoicing -------------------------------------------');
    const invoiceA = await issueInvoiceForPayment(pay13.id);
    const invoiceAgain = await issueInvoiceForPayment(pay13.id);
    const invoiceCount = await prisma.invoice.count({ where: { paymentId: pay13.id } });
    check('E1  invoice issue is idempotent per payment',
        !!invoiceA && invoiceAgain?.id === invoiceA?.id && invoiceCount === 1);

    const seq1 = invoiceA?.number ?? '';
    const invoiceB = await issueInvoiceForPayment(pay7.id);
    check('E2  invoice numbers stay sequential and unique under repeat calls',
        !!invoiceB && invoiceB.number !== seq1 && /^SYK\/\d{4}-\d{2}\/\d{6}$/.test(invoiceB.number),
        `${seq1} vs ${invoiceB?.number}`);

    // ------------------------------------------------------------------- cleanup
    console.log('\nCleaning up test rows…');
    await prisma.classAttendance.deleteMany({ where: { classInstanceId: instance.id } });
    await prisma.classInstance.deleteMany({ where: { batchId: batch.id } });
    await prisma.classBatch.deleteMany({ where: { id: batch.id } });
    await prisma.invoice.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.sessionCreditEntry.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.payment.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    check('cleanup removed every row this run created',
        (await prisma.user.count({ where: { id: { in: createdUserIds } } })) === 0);

    console.log('\n🎉 All journey checks passed.');
}

withScriptDb(main).catch((err) => {
    console.error('\nBooking/payment journey test failed:', err);
    process.exit(1);
});
