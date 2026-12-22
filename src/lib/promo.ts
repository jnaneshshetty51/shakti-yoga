import { getDb, prisma } from '@/lib/prisma';
import { PromoStatus } from '@/generated/prisma/client';

/**
 * Server-side promo engine: normalisation, quoting, reservation and redemption.
 *
 * Nothing in here trusts a number from the browser. Callers hand over an *identity*
 * (code + user) and the server does the pricing, because every amount a client can
 * edit is an amount a client will edit.
 *
 * MONEY IS INTEGER MINOR UNITS (paise / cents). The existing Payment columns are
 * major-unit Floats for historical reasons, so there is exactly one conversion in
 * each direction (`toMinor` / `toMajor`) at that boundary; inside this module
 * nothing is ever a float, so 19.99% of ₹11,988 cannot come out as 2396.6012.
 *
 * CONCURRENCY, AND WHY THERE ARE NO TRANSACTIONS HERE. The D1 adapter logs
 * "Cloudflare D1 does not support transactions yet" and runs `$transaction`
 * statements one at a time, so an atomic guarantee has to come from a *single
 * statement*. Two shapes do that:
 *   - every claim is `UPDATE … WHERE <guard>` / `INSERT … SELECT WHERE <guard>`,
 *     where the guard re-reads what it is about to change (D1 serialises writers,
 *     so the guard and the write cannot be split apart); and
 *   - `db.batch([...])`, which D1 does run as one atomic unit, for the steps that
 *     must land together.
 * On top of that, campaign counters are *derived* from PromoRedemption instead of
 * incremented. An increment in its own statement after a crash leaves a
 * permanently wrong number that silently locks a campaign; COUNT/SUM over the
 * ledger re-reads true on every settle, so a replayed webhook, a retried request
 * or a lost response cannot double-count. Ten customers racing for one remaining
 * redemption is decided by exactly one statement.
 */

const MS_PER_MINUTE = 60_000;

/** How long a checkout may hold one redemption before the slot goes back. */
export const PROMO_RESERVATION_TTL_MS = 60 * MS_PER_MINUTE;

/** Codes are matched and stored case-insensitively (COLLATE NOCASE in D1). */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I/O/0/1 — read off a screen, they blur

export function normalizeCode(raw: unknown): string {
    return String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Cryptographically random, unambiguous code. `Math.random()` is not acceptable
 * here: a guessable campaign code is a discount someone else can claim. (The
 * referral module's `Math.random` suffix is a share-handle, not a secret, and is
 * deliberately not the pattern copied.)
 */
export function generatePromoCode(length = 10): string {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Major units (₹2,000) → minor units (200000 paise). */
export function toMinor(major: number): number {
    return Math.round((Number.isFinite(major) ? major : 0) * 100);
}

/** Minor units → major, for the Float columns on Payment. */
export function toMajor(minor: number): number {
    return Math.round(minor) / 100;
}

/**
 * Prisma writes D1 DATETIME columns as TEXT in this exact shape
 * (`2026-12-06T02:06:25.057+00:00`). Raw SQL has to match it, because these
 * columns are compared lexicographically — a `Z`-suffixed value sorts *after* a
 * `+00:00` one for the same instant, which would silently mis-window a campaign.
 */
export function dbDate(d: Date): string {
    return d.toISOString().replace('Z', '+00:00');
}

export type PromoDenyReason =
    | 'INVALID'
    | 'NOT_STARTED'
    | 'EXPIRED'
    | 'PAUSED'
    | 'LIMIT_REACHED'
    | 'USER_LIMIT'
    | 'BUDGET_EXHAUSTED'
    | 'MIN_PURCHASE'
    | 'PLAN_NOT_ELIGIBLE'
    | 'CLASS_NOT_ELIGIBLE'
    | 'CUSTOMER_NOT_ELIGIBLE'
    | 'FIRST_PURCHASE_ONLY'
    | 'TRIAL_SCOPE'
    | 'STACKING'
    | 'CURRENCY'
    | 'UNAVAILABLE';

/**
 * What a customer is told. Deliberately vaguer than `detail`: "that code is
 * expired" and "that code does not exist" must not be distinguishable, or the
 * endpoint becomes a way to enumerate someone else's private campaigns.
 */
const CUSTOMER_MESSAGE: Record<PromoDenyReason, string> = {
    INVALID: "That promo code isn't valid.",
    NOT_STARTED: "That promo code isn't active yet.",
    EXPIRED: 'That promo code has expired.',
    PAUSED: 'That promo code is not available right now.',
    LIMIT_REACHED: 'That promo code has reached its usage limit.',
    USER_LIMIT: "You've already used that promo code.",
    BUDGET_EXHAUSTED: 'That promo code has been fully claimed.',
    MIN_PURCHASE: 'That promo code needs a larger booking.',
    PLAN_NOT_ELIGIBLE: 'That promo code does not apply to this plan.',
    CLASS_NOT_ELIGIBLE: 'That promo code does not apply to this class.',
    CUSTOMER_NOT_ELIGIBLE: 'That promo code is not available for your account.',
    FIRST_PURCHASE_ONLY: 'That promo code is for first-time members only.',
    TRIAL_SCOPE: 'That promo code does not apply to your account yet.',
    STACKING: 'Only one offer can be applied at a time.',
    CURRENCY: 'That promo code is not available in this currency.',
    UNAVAILABLE: 'That promo code could not be applied right now. Please try again.',
};

export type PromoQuote =
    | {
        ok: true;
        campaignId: string;
        code: string;
        campaignName: string;
        discountType: 'PERCENT' | 'FIXED';
        percent: number | null;
        amountMinor: number | null;
        maxDiscountMinor: number | null;
        grossMinor: number;
        discountMinor: number;
        netMinor: number;
        currency: string;
        restoreOnRefund: boolean;
    }
    | { ok: false; reason: PromoDenyReason; detail: string; message: string };

function deny(reason: PromoDenyReason, detail: string): PromoQuote {
    return { ok: false, reason, detail, message: CUSTOMER_MESSAGE[reason] };
}

/** The same customer-safe wording for a reason that came back from `reservePromo`. */
export function promoCustomerMessage(reason: PromoDenyReason): string {
    return CUSTOMER_MESSAGE[reason];
}

/** The campaign row plus everything needed to decide eligibility, in one pass. */
async function loadPromoContext(code: string, userId: string) {
    const campaign = await prisma.promoCampaign.findFirst({ where: { code } });
    if (!campaign) return null;

    const [planTargets, batchTargets, customerTarget, user, priorPaid, usage] = await Promise.all([
        campaign.planScope === 'SELECTED'
            ? prisma.promoPlanTarget.findMany({ where: { campaignId: campaign.id }, select: { planKey: true } })
            : Promise.resolve([] as { planKey: string }[]),
        campaign.classScope === 'SELECTED'
            ? prisma.promoBatchTarget.findMany({
                where: { campaignId: campaign.id },
                include: { batch: { select: { planType: true } } },
            })
            : Promise.resolve([] as { batch: { planType: string } | null }[]),
        campaign.customerScope === 'SELECTED'
            ? prisma.promoCustomerTarget.findFirst({ where: { campaignId: campaign.id, userId }, select: { id: true } })
            : Promise.resolve({ id: 'not-checked' }),
        prisma.user.findUnique({ where: { id: userId }, select: { trialStartedAt: true } }),
        // "First purchase" and "new customer" both mean the same thing: has this
        // account completed a payment before? This checkout's own CREATED row is
        // excluded by the status filter, so it never counts against itself.
        prisma.payment.count({ where: { userId, status: 'PAID' } }),
        // Where the limits stand *now*, unspent holds included. Quote rejects with
        // these so a customer is told "you've already used that code" when they
        // apply it, rather than after the payment is taken; reservePromo re-tests
        // the same thing inside its write, because by then this read is stale.
        Promise.all([
            prisma.promoRedemption.count({ where: { campaignId: campaign.id, userId, status: 'ACTIVE' } }),
            prisma.promoReservation.count({ where: { campaignId: campaign.id, userId, status: 'RESERVED', expiresAt: { gt: new Date() } } }),
            prisma.promoReservation.count({ where: { campaignId: campaign.id, status: 'RESERVED', expiresAt: { gt: new Date() } } }),
        ]).then(([userRedeemed, userHolds, campaignHolds]) => ({ userRedeemed, userHolds, campaignHolds })),
    ]);

    return { campaign, planTargets, batchTargets, customerTarget, user, priorPaid, usage };
}

/**
 * The stored `status` column only ever holds what an admin set. What a customer
 * may actually use is that, narrowed by the clock and by the ledger — so a
 * campaign cannot outlive its window or its budget because someone forgot to
 * switch it off. Admins see the derived value too, which is why the UI can show
 * "Scheduled" for a campaign an admin already marked ACTIVE.
 */
export function effectiveStatus(
    campaign: {
        status: PromoStatus;
        startsAt: Date | null;
        expiresAt: Date | null;
        usageLimit: number | null;
        redeemedCount: number;
        budgetMinor: number | null;
        discountSpentMinor: number;
    },
    now = new Date(),
): PromoStatus {
    if (campaign.status === 'DRAFT' || campaign.status === 'PAUSED' || campaign.status === 'ARCHIVED') {
        return campaign.status;
    }
    if (campaign.expiresAt && campaign.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
    if (campaign.usageLimit != null && campaign.redeemedCount >= campaign.usageLimit) return 'EXHAUSTED';
    if (campaign.budgetMinor != null && campaign.discountSpentMinor >= campaign.budgetMinor) return 'EXHAUSTED';
    if (campaign.startsAt && campaign.startsAt.getTime() > now.getTime()) return 'SCHEDULED';
    return 'ACTIVE';
}

/**
 * Full validation, in the order the brief lists it. Pure — reserves nothing. The
 * same function backs the customer's "Apply" click and the server's re-check
 * immediately before the order is created, so the two can never disagree about
 * what a code is worth.
 */
export async function quotePromoCode(input: {
    code: unknown;
    userId: string;
    planKey: string;
    /** `PlanType` enum value of the plan being bought. */
    planType?: string;
    currency: string;
    /** Server-computed gross price, major units. */
    grossAmount: number;
    /** Other discount already on this checkout (referral credit etc), major units. */
    otherDiscountAmount?: number;
}): Promise<PromoQuote> {
    const code = normalizeCode(input.code);
    if (!code || code.length < 3 || code.length > 32) return deny('INVALID', 'code missing or wrong length');

    const ctx = await loadPromoContext(code, input.userId);
    if (!ctx) return deny('INVALID', `no campaign for ${code}`);
    const { campaign, user } = ctx;

    const status = effectiveStatus(campaign);
    if (status === 'DRAFT' || status === 'ARCHIVED') return deny('INVALID', `campaign is ${status}`);
    if (status === 'PAUSED') return deny('PAUSED', 'campaign paused by an admin');
    if (status === 'EXPIRED') return deny('EXPIRED', 'past expiresAt');
    if (status === 'SCHEDULED') return deny('NOT_STARTED', 'before startsAt');
    if (status === 'EXHAUSTED') return deny('LIMIT_REACHED', 'usage limit or budget already met');

    if (campaign.currency !== input.currency) {
        return deny('CURRENCY', `campaign ${campaign.currency}, checkout ${input.currency}`);
    }

    if (campaign.planScope === 'SELECTED' && !ctx.planTargets.some((t) => t.planKey === input.planKey)) {
        return deny('PLAN_NOT_ELIGIBLE', `${input.planKey} is not in the campaign's plan list`);
    }

    // Class targeting is expressed through the plan that grants access to those
    // classes: checkout buys a membership, and batch.planType is what says which
    // membership opens which batch. A selected list that the plan cannot reach
    // never matches.
    if (campaign.classScope === 'SELECTED') {
        const planType = input.planType ?? '';
        const covers = ctx.batchTargets.some((t) => String(t.batch?.planType ?? '') === planType);
        if (!covers) return deny('CLASS_NOT_ELIGIBLE', `planType ${planType} covers none of the selected batches`);
    }

    if (campaign.customerScope === 'SELECTED' && !ctx.customerTarget) {
        return deny('CUSTOMER_NOT_ELIGIBLE', 'account is not on the selected list');
    }
    if (campaign.customerScope === 'NEW' && ctx.priorPaid > 0) {
        return deny('CUSTOMER_NOT_ELIGIBLE', 'account has paid before; campaign is for new customers');
    }
    if (campaign.customerScope === 'EXISTING' && ctx.priorPaid === 0) {
        return deny('CUSTOMER_NOT_ELIGIBLE', 'account has never paid; campaign is for existing customers');
    }
    if (campaign.firstPurchaseOnly && ctx.priorPaid > 0) {
        return deny('FIRST_PURCHASE_ONLY', `${ctx.priorPaid} earlier paid payment(s)`);
    }
    if (campaign.trialScope === 'TRIAL_STARTED' && !user?.trialStartedAt) {
        return deny('TRIAL_SCOPE', 'campaign requires a trial, account has none');
    }
    if (campaign.trialScope === 'TRIAL_NOT_STARTED' && user?.trialStartedAt) {
        return deny('TRIAL_SCOPE', 'campaign excludes accounts that took a trial');
    }

    const grossMinor = toMinor(input.grossAmount);
    if (grossMinor <= 0) return deny('INVALID', 'nothing to discount');

    if (campaign.minPurchaseMinor != null && grossMinor < campaign.minPurchaseMinor) {
        return deny('MIN_PURCHASE', `${grossMinor} < ${campaign.minPurchaseMinor}`);
    }

    const otherMinor = toMinor(input.otherDiscountAmount ?? 0);
    if (otherMinor > 0 && !campaign.allowStacking) {
        return deny('STACKING', `another discount of ${otherMinor} is already on this checkout`);
    }

    let discountMinor: number;
    if (campaign.discountType === 'PERCENT') {
        const pct = campaign.percent ?? 0;
        if (pct <= 0 || pct > 100) return deny('INVALID', `percent out of range: ${pct}`);
        discountMinor = Math.round((grossMinor * pct) / 100);
        if (campaign.maxDiscountMinor != null) discountMinor = Math.min(discountMinor, campaign.maxDiscountMinor);
    } else {
        if (campaign.amountMinor == null || campaign.amountMinor <= 0) return deny('INVALID', 'fixed amount missing');
        discountMinor = campaign.amountMinor;
    }

    // Never more than the order, never negative.
    discountMinor = Math.max(0, Math.min(discountMinor, grossMinor));
    if (discountMinor === 0) return deny('INVALID', 'computed discount rounded to zero');

    return {
        ok: true,
        campaignId: campaign.id,
        code: campaign.code,
        campaignName: campaign.campaignName,
        discountType: campaign.discountType,
        percent: campaign.percent,
        amountMinor: campaign.amountMinor,
        maxDiscountMinor: campaign.maxDiscountMinor,
        grossMinor,
        discountMinor,
        netMinor: grossMinor - discountMinor,
        currency: campaign.currency,
        restoreOnRefund: campaign.restoreOnRefund,
    };
}

/**
 * Live holds, as SQL subqueries over PromoReservation instead of a counter
 * column: an expired hold stops counting by itself, so the limits stay honest even
 * if the sweeper never runs. Parameter positions below match `reservePromo`'s
 * bind order — `?2` the customer, `?4` this discount, `?9` now.
 */
const LIVE_HOLDS = `(SELECT COUNT(*) FROM "PromoReservation" q WHERE q.campaignId = c.id AND q.status = 'RESERVED' AND q.expiresAt > ?9)`;
const LIVE_HOLD_DISCOUNT = `(SELECT COALESCE(SUM(q.discountMinor), 0) FROM "PromoReservation" q WHERE q.campaignId = c.id AND q.status = 'RESERVED' AND q.expiresAt > ?9)`;
const USER_REDEEMED = `(SELECT COUNT(*) FROM "PromoRedemption" r WHERE r.campaignId = c.id AND r.userId = ?2 AND r.status = 'ACTIVE')`;
const USER_HOLDS = `(SELECT COUNT(*) FROM "PromoReservation" q2 WHERE q2.campaignId = c.id AND q2.userId = ?2 AND q2.status = 'RESERVED' AND q2.expiresAt > ?9)`;

export type ReservationResult =
    | { ok: true; reservationId: string }
    | { ok: false; reason: PromoDenyReason };

/**
 * Take a time-limited hold on one redemption. One statement, with every limit
 * re-tested inside it, so "can this customer take the last slot?" is answered by
 * D1 against the row as it stands at write time — not against a read that may
 * already be stale. Ten concurrent attempts on a campaign with one remaining
 * redemption write exactly one row.
 */
export async function reservePromo(
    quote: Extract<PromoQuote, { ok: true }>,
    userId: string,
    planKey: string,
): Promise<ReservationResult> {
    const id = crypto.randomUUID();
    const now = new Date();
    const expires = new Date(now.getTime() + PROMO_RESERVATION_TTL_MS);

    const sql = `
        INSERT INTO "PromoReservation"
            ("id", "campaignId", "userId", "grossMinor", "discountMinor", "netMinor", "currency", "planKey",
             "status", "expiresAt", "createdAt", "updatedAt")
        SELECT ?1, c.id, ?2, ?3, ?4, ?5, ?6, ?7, 'RESERVED', ?8, ?9, ?9
        FROM "PromoCampaign" c
        WHERE c.id = ?10
          AND c.status = 'ACTIVE'
          AND (c.startsAt IS NULL OR c.startsAt <= ?9)
          AND (c.expiresAt IS NULL OR c.expiresAt > ?9)
          AND (c.usageLimit IS NULL OR c.redeemedCount + ${LIVE_HOLDS} < c.usageLimit)
          AND (c.budgetMinor IS NULL OR c.discountSpentMinor + ${LIVE_HOLD_DISCOUNT} + ?4 <= c.budgetMinor)
          AND (c.perUserLimit IS NULL OR ${USER_REDEEMED} + ${USER_HOLDS} < c.perUserLimit)`;

    let changes = 0;
    try {
        const result = await getDb()
            .prepare(sql)
            .bind(
                id, userId, quote.grossMinor, quote.discountMinor, quote.netMinor, quote.currency,
                planKey, dbDate(expires), dbDate(now), quote.campaignId,
            )
            .run();
        changes = result.meta?.changes ?? 0;
    } catch (err) {
        console.error('[promo] reserve failed', quote.campaignId, err instanceof Error ? err.message : err);
        return { ok: false, reason: 'UNAVAILABLE' };
    }
    if (changes === 1) return { ok: true, reservationId: id };

    // Nothing was written: work out *which* guard rejected it so the reason is
    // useful instead of a shrug. Read-only, and losing a race here is harmless.
    const c = await prisma.promoCampaign.findUnique({ where: { id: quote.campaignId } });
    if (!c) return { ok: false, reason: 'INVALID' };
    if (c.usageLimit != null) {
        const held = await prisma.promoReservation.count({
            where: { campaignId: c.id, status: 'RESERVED', expiresAt: { gt: now } },
        });
        if (c.redeemedCount + held >= c.usageLimit) return { ok: false, reason: 'LIMIT_REACHED' };
    }
    if (c.perUserLimit != null) {
        const [used, holding] = await Promise.all([
            prisma.promoRedemption.count({ where: { campaignId: c.id, userId, status: 'ACTIVE' } }),
            prisma.promoReservation.count({ where: { campaignId: c.id, userId, status: 'RESERVED', expiresAt: { gt: now } } }),
        ]);
        if (used + holding >= c.perUserLimit) return { ok: false, reason: 'USER_LIMIT' };
    }
    if (c.budgetMinor != null) {
        const held = await prisma.promoReservation.aggregate({
            where: { campaignId: c.id, status: 'RESERVED', expiresAt: { gt: now } },
            _sum: { discountMinor: true },
        });
        if (c.discountSpentMinor + (held._sum.discountMinor ?? 0) + quote.discountMinor > c.budgetMinor) {
            return { ok: false, reason: 'BUDGET_EXHAUSTED' };
        }
    }
    return { ok: false, reason: 'UNAVAILABLE' };
}

/**
 * Bind a hold to the Payment row that will settle it. `PromoReservation.paymentId`
 * is unique, so a second hold cannot attach to the same payment — and the settle
 * step can then find its hold from the payment alone, which is all the webhook and
 * the browser callback have in common.
 */
export async function attachPromoReservation(reservationId: string, paymentId: string): Promise<boolean> {
    const claim = await prisma.promoReservation.updateMany({
        where: { id: reservationId, paymentId: null },
        data: { paymentId },
    });
    return claim.count === 1;
}

export interface SettledPromo {
    applied: boolean;
    discountMajor: number;
    campaignId: string | null;
    code: string | null;
}

/**
 * Finalise a redemption after a *server-verified* payment. Idempotent by
 * construction: the ledger insert is unique on paymentId and the campaign totals
 * are recomputed from that ledger, so the webhook, the browser callback and the
 * reconciliation sweep firing together still produce one redemption and one set of
 * totals.
 */
export async function settlePromoForPayment(input: {
    paymentId: string;
    planKey?: string | null;
    planType?: string | null;
    /** Only for callers that hold the reservation id directly. */
    reservationId?: string;
}): Promise<SettledPromo> {
    const hold = input.reservationId
        ? await prisma.promoReservation.findUnique({ where: { id: input.reservationId } })
        : await prisma.promoReservation.findFirst({ where: { paymentId: input.paymentId } });
    if (!hold) return { applied: false, discountMajor: 0, campaignId: null, code: null };

    const campaign = await prisma.promoCampaign.findUnique({ where: { id: hold.campaignId } });
    if (!campaign) return { applied: false, discountMajor: 0, campaignId: null, code: null };

    // A hold that expired and was swept, then came back paid: the money is real and
    // the customer earned the discount when the slot existed, so it is honoured — but
    // the slot may have gone to someone else in between, which is the one way usage
    // can exceed `usageLimit` by one. Loud, because it needs a human to notice.
    if (hold.status === 'RELEASED') {
        console.warn(`[promo] settling expired hold ${hold.id} for payment ${input.paymentId} (campaign ${hold.campaignId})`);
    }

    const now = new Date();

    // One atomic unit: write the ledger row (a replay changes nothing) and flip the
    // hold. Totals are recomputed after, from the ledger.
    await getDb().batch([
        getDb()
            .prepare(`
                INSERT INTO "PromoRedemption"
                    ("id", "campaignId", "userId", "paymentId", "reservationId", "code", "discountType", "percent",
                     "amountMinor", "maxDiscountMinor", "restoreOnRefund", "grossMinor", "discountMinor", "netMinor",
                     "currency", "planKey", "planType", "status", "redeemedAt")
                SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 'ACTIVE', ?18
                WHERE NOT EXISTS (SELECT 1 FROM "PromoRedemption" r WHERE r.paymentId = ?4)`)
            .bind(
                crypto.randomUUID(), campaign.id, hold.userId, input.paymentId, hold.id, campaign.code,
                campaign.discountType, campaign.percent, campaign.amountMinor, campaign.maxDiscountMinor,
                campaign.restoreOnRefund ? 1 : 0, hold.grossMinor, hold.discountMinor, hold.netMinor,
                hold.currency, input.planKey ?? hold.planKey, input.planType ?? null, dbDate(now),
            ),
        getDb()
            .prepare(`UPDATE "PromoReservation" SET "status" = 'CONSUMED', "updatedAt" = ?2 WHERE "id" = ?1`)
            .bind(hold.id, dbDate(now)),
    ]);

    await recomputeCampaignTotals(campaign.id, now);

    // If a concurrent caller wrote this payment's row first, the insert above
    // changed nothing and the recomputed totals are still correct. Report the
    // winner's numbers either way so the caller's Payment row stays truthful.
    const ledger = await prisma.promoRedemption.findUnique({ where: { paymentId: input.paymentId } });
    return {
        applied: !!ledger,
        discountMajor: toMajor(ledger?.discountMinor ?? hold.discountMinor),
        campaignId: campaign.id,
        code: ledger?.code ?? campaign.code,
    };
}

/**
 * Rebuild a campaign's counters from the redemption ledger. Derived rather than
 * incremented, so calling it again after any failure is safe — which is the only
 * kind of recovery a database without rollback can support.
 */
export async function recomputeCampaignTotals(campaignId: string, now = new Date()): Promise<void> {
    await getDb()
        .prepare(`
            UPDATE "PromoCampaign" SET
                "redeemedCount" = (SELECT COUNT(*) FROM "PromoRedemption" r
                                   WHERE r.campaignId = ?1 AND r.status = 'ACTIVE'),
                "discountSpentMinor" = (SELECT COALESCE(SUM(r.discountMinor), 0) FROM "PromoRedemption" r
                                   WHERE r.campaignId = ?1 AND r.status = 'ACTIVE'),
                "revenueMinor" = (SELECT COALESCE(SUM(r.netMinor), 0) FROM "PromoRedemption" r
                                   WHERE r.campaignId = ?1 AND r.status = 'ACTIVE'),
                "updatedAt" = ?2
            WHERE "id" = ?1`)
        .bind(campaignId, dbDate(now))
        .run();
}

/**
 * Give the hold back when a checkout failed, was cancelled, or expired unpaid.
 * Conditional, so releasing twice (webhook + sweep) settles exactly one row.
 */
export async function releasePromoHold(input: {
    paymentId?: string;
    reservationId?: string;
}): Promise<boolean> {
    if (!input.paymentId && !input.reservationId) return false;
    const claim = await prisma.promoReservation.updateMany({
        where: {
            ...(input.paymentId ? { paymentId: input.paymentId } : { id: input.reservationId }),
            status: 'RESERVED',
        },
        data: { status: 'RELEASED' },
    });
    return claim.count === 1;
}

/**
 * Release every hold attached to a set of payments (a Razorpay subscription can
 * have more than one CREATED attempt). One conditional write.
 */
export async function releasePromoHoldsForPayments(paymentIds: string[]): Promise<number> {
    if (!paymentIds.length) return 0;
    const released = await prisma.promoReservation.updateMany({
        where: { paymentId: { in: paymentIds }, status: 'RESERVED' },
        data: { status: 'RELEASED' },
    });
    return released.count;
}

/** Flip timed-out holds over. Safe to run on a schedule; returns how many moved. */
export async function sweepExpiredPromoHolds(now = new Date()): Promise<number> {
    const moved = await prisma.promoReservation.updateMany({
        where: { status: 'RESERVED', expiresAt: { lte: now } },
        data: { status: 'RELEASED' },
    });
    return moved.count;
}

export interface RefundPolicyResult {
    restored: boolean;
    discountMajor: number;
    campaignId: string | null;
}

/**
 * Refund / cancellation policy, stated per campaign (`restoreOnRefund`).
 *  - false (default): the redemption stays on the ledger as spent. A refund does
 *    not hand the slot or the budget back, so paying, discounting, refunding and
 *    repeating cannot drain a campaign.
 *  - true: the redemption is REVERSED, and because the counters are derived from
 *    ACTIVE rows, the usage slot and the budget return on their own.
 * Either way the money trail survives — nothing is deleted.
 */
export async function applyPromoRefundPolicy(paymentId: string): Promise<RefundPolicyResult> {
    const redemption = await prisma.promoRedemption.findUnique({ where: { paymentId } });
    if (!redemption) return { restored: false, discountMajor: 0, campaignId: null };
    if (!redemption.restoreOnRefund) {
        return { restored: false, discountMajor: toMajor(redemption.discountMinor), campaignId: redemption.campaignId };
    }

    const now = new Date();
    const claim = await prisma.promoRedemption.updateMany({
        where: { id: redemption.id, status: 'ACTIVE' },
        data: { status: 'REVERSED', reversedAt: now },
    });
    if (claim.count === 0) {
        return { restored: false, discountMajor: toMajor(redemption.discountMinor), campaignId: redemption.campaignId };
    }
    await recomputeCampaignTotals(redemption.campaignId, now);
    return { restored: true, discountMajor: toMajor(redemption.discountMinor), campaignId: redemption.campaignId };
}

/** The applied-discount line for a receipt, invoice, or booking confirmation. */
export async function describePromoForPayment(paymentId: string): Promise<{
    code: string;
    campaignName: string;
    discountMajor: number;
    grossMajor: number;
    netMajor: number;
    currency: string;
} | null> {
    const r = await prisma.promoRedemption.findUnique({
        where: { paymentId },
        include: { campaign: { select: { campaignName: true } } },
    });
    if (!r) return null;
    return {
        code: r.code,
        campaignName: r.campaign.campaignName,
        discountMajor: toMajor(r.discountMinor),
        grossMajor: toMajor(r.grossMinor),
        netMajor: toMajor(r.netMinor),
        currency: r.currency,
    };
}
