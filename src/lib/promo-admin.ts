/**
 * Admin-side promo campaign handling: parse + validate a form body, and shape a
 * campaign for the dashboard. Shared by the create and update routes so the two
 * can never disagree about what a valid campaign is — a rule enforced on one path
 * and forgotten on the other is how a campaign ends up with a budget smaller than
 * its own discount.
 *
 * Money crosses here in MAJOR units (the admin types ₹500, not 50000) and leaves
 * in the schema's INTEGER MINOR units. `effectiveStatus` and the reservation
 * guards in promo.ts own the customer-facing half.
 */

import { prisma } from '@/lib/prisma';
import { Prisma, PromoDiscountType, PromoStatus } from '@/generated/prisma/client';
import { bool, int, isoDate, oneOf, optStr, str, ValidationError } from '@/lib/validation';
import { LADDER, formatPrice, isPlanKey } from '@/lib/pricing';
import { effectiveStatus, generatePromoCode, normalizeCode, toMajor, toMinor } from '@/lib/promo';

const CODE_RE = /^[A-Z0-9][A-Z0-9-]{2,31}$/;

export const PROMO_STATUSES = [
    'DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'EXPIRED', 'EXHAUSTED', 'ARCHIVED',
] as const satisfies readonly PromoStatus[];

/**
 * What the dashboard may switch a campaign to. EXPIRED / EXHAUSTED are left out:
 * those are facts about the clock and the ledger, which `effectiveStatus` derives,
 * so an admin writing them by hand would be overwritten on the next settle.
 * SCHEDULED is derived too, but it is accepted here so "Scheduled" is a reachable
 * intent rather than only an accident of startsAt.
 */
export const PROMO_SETTABLE_STATUSES = [
    'DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'ARCHIVED',
] as const satisfies readonly PromoStatus[];

export interface CampaignDraft {
    data: {
        code: string;
        campaignName: string;
        description: string | null;
        status: PromoStatus;
        discountType: PromoDiscountType;
        percent: number | null;
        amountMinor: number | null;
        currency: string;
        maxDiscountMinor: number | null;
        minPurchaseMinor: number | null;
        startsAt: Date | null;
        expiresAt: Date | null;
        usageLimit: number | null;
        perUserLimit: number | null;
        budgetMinor: number | null;
        allowStacking: boolean;
        firstPurchaseOnly: boolean;
        trialScope: 'ANY' | 'TRIAL_STARTED' | 'TRIAL_NOT_STARTED';
        customerScope: 'ALL' | 'NEW' | 'EXISTING' | 'SELECTED';
        planScope: 'ALL' | 'SELECTED';
        classScope: 'ALL' | 'SELECTED';
        restoreOnRefund: boolean;
    };
    planKeys: string[];
    batchIds: string[];
    userIds: string[];
}

/** Blank / absent means "no cap" everywhere a limit is nullable. */
function optInt(value: unknown, opts: { label: string; min: number; max?: number }): number | null {
    if (value === undefined || value === null || value === '') return null;
    return int(value, opts);
}

/** Rupees in, paise out — and never a float past this line. */
function optMoneyMinor(value: unknown, label: string): number | null {
    if (value === undefined || value === null || value === '') return null;
    const major = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(major) || major < 0) throw new ValidationError(`${label} must be a number >= 0.`);
    if (major > 100_000_000) throw new ValidationError(`${label} is too large.`);
    return toMinor(major);
}

function optDate(value: unknown, label: string): Date | null {
    if (value === undefined || value === null || value === '') return null;
    return isoDate(value, label);
}

/** `["a","b"]` or `"a,b"` both arrive from forms; empty means "unset". */
function idList(value: unknown, label: string): string[] {
    const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
    const out = raw.map((v) => String(v ?? '').trim()).filter(Boolean);
    if (out.length > 500) throw new ValidationError(`${label} accepts at most 500 entries.`);
    return Array.from(new Set(out));
}

/**
 * Validate a create/update body into a ready-to-write draft.
 * `existingId` is the row being edited, for the rules that only make sense against
 * history: a code or currency that already has redemptions attached is frozen,
 * because those rows quote it.
 */
export async function parseCampaignBody(
    body: Record<string, unknown>,
    opts: { existingId?: string } = {},
): Promise<CampaignDraft> {
    const existing = opts.existingId
        ? await prisma.promoCampaign.findUnique({
            where: { id: opts.existingId },
            select: {
                code: true,
                currency: true,
                status: true,
                redemptions: { where: { status: 'ACTIVE' }, select: { id: true }, take: 1 },
            },
        })
        : null;
    if (opts.existingId && !existing) throw new ValidationError('Campaign not found.');
    const locked = !!existing?.redemptions.length;

    const campaignName = str(body.campaignName, { label: 'campaign name', min: 2, max: 80 });
    const description = optStr(body.description, { label: 'description', max: 500 }) ?? null;

    const code = normalizeCode(body.code ?? '');
    let finalCode = code;
    if (!finalCode) {
        if (existing) {
            // An empty code box on an edit means "leave it alone", not "mint a new
            // one": redemptions already quote this exact string.
            finalCode = existing.code;
        } else {
            // Retry the unlikely collision rather than failing the save.
            for (let attempt = 0; attempt < 5 && !finalCode; attempt += 1) {
                const candidate = generatePromoCode();
                const clash = await prisma.promoCampaign.findFirst({ where: { code: candidate }, select: { id: true } });
                if (!clash) finalCode = candidate;
            }
            if (!finalCode) throw new ValidationError('Could not generate a free code — type one in instead.');
        }
    }
    if (!CODE_RE.test(finalCode)) {
        throw new ValidationError('Code must be 3-32 characters: letters, digits or dashes, starting with a letter or digit.');
    }
    if (locked && existing && finalCode !== existing.code) {
        // Redemptions snapshot the code, so history would survive a rename — but
        // support looks campaigns up *by* the code customers quoted. Changing it
        // mid-flight would break that for every past order.
        throw new ValidationError(
            `This campaign already has redemptions, so its code is locked to ${existing.code}.`,
        );
    }

    const discountType = oneOf(body.discountType, ['PERCENT', 'FIXED'] as const, 'discount type');
    const percent = discountType === 'PERCENT'
        ? int(body.percent, { label: 'percentage', min: 1, max: 100 })
        : null;
    let amountMinor: number | null = null;
    if (discountType === 'FIXED') {
        amountMinor = optMoneyMinor(body.amount, 'discount amount');
        if (amountMinor === null || amountMinor <= 0) {
            throw new ValidationError('Discount amount must be greater than zero.');
        }
    }

    const currency = oneOf(body.currency ?? 'INR', ['INR', 'USD'] as const, 'currency');
    if (locked && existing && currency !== existing.currency) {
        throw new ValidationError(
            `This campaign already has redemptions, so its currency is locked to ${existing.currency}.`,
        );
    }

    const maxDiscountMinor = optMoneyMinor(body.maxDiscount, 'maximum discount');
    if (maxDiscountMinor !== null && maxDiscountMinor <= 0) {
        throw new ValidationError('Maximum discount must be greater than zero, or left empty for no cap.');
    }
    if (maxDiscountMinor !== null && amountMinor !== null && maxDiscountMinor < amountMinor) {
        throw new ValidationError('A cap below the fixed discount would make every redemption smaller than configured.');
    }
    const minPurchaseMinor = optMoneyMinor(body.minPurchase, 'minimum purchase');

    const startsAt = optDate(body.startsAt, 'start date');
    const expiresAt = optDate(body.expiresAt, 'expiry date');
    if (startsAt && expiresAt && expiresAt.getTime() <= startsAt.getTime()) {
        throw new ValidationError('Expiry must be after the start date.');
    }

    const usageLimit = optInt(body.usageLimit, { label: 'usage limit', min: 1, max: 1_000_000 });
    const perUserLimit = optInt(body.perUserLimit, { label: 'per-customer limit', min: 1, max: 1_000 });
    const budgetMinor = optMoneyMinor(body.budget, 'campaign budget');
    if (budgetMinor !== null && budgetMinor <= 0) {
        throw new ValidationError('Budget must be greater than zero, or left empty for no cap.');
    }
    if (budgetMinor !== null && amountMinor !== null && budgetMinor < amountMinor) {
        throw new ValidationError('The budget is smaller than one discount, so no customer could ever use this code.');
    }

    const customerScope = oneOf(body.customerScope ?? 'ALL', ['ALL', 'NEW', 'EXISTING', 'SELECTED'] as const, 'customer eligibility');
    const planScope = oneOf(body.planScope ?? 'ALL', ['ALL', 'SELECTED'] as const, 'plan applicability');
    const classScope = oneOf(body.classScope ?? 'ALL', ['ALL', 'SELECTED'] as const, 'class applicability');
    const trialScope = oneOf(body.trialScope ?? 'ANY', ['ANY', 'TRIAL_STARTED', 'TRIAL_NOT_STARTED'] as const, 'trial eligibility');

    const planKeys = idList(body.planKeys, 'plans');
    if (planKeys.some((k) => !isPlanKey(k))) {
        throw new ValidationError(`Unknown membership selected. Valid plans: ${LADDER.join(', ')}.`);
    }
    const batchIds = idList(body.batchIds, 'classes');
    const userIds = idList(body.userIds, 'customers');

    if (planScope === 'SELECTED' && planKeys.length === 0) {
        throw new ValidationError('Choose at least one membership, or set applicability back to all plans.');
    }
    if (classScope === 'SELECTED' && batchIds.length === 0) {
        throw new ValidationError('Choose at least one class batch, or set applicability back to all classes.');
    }
    if (customerScope === 'SELECTED' && userIds.length === 0) {
        throw new ValidationError('Choose at least one customer, or set eligibility back to all customers.');
    }

    // Existence checks for ids we were actually given — a mistyped batch id would
    // otherwise sit on the campaign silently, narrowing it forever.
    if (batchIds.length) {
        const found = await prisma.classBatch.findMany({ where: { id: { in: batchIds } }, select: { id: true } });
        if (found.length !== batchIds.length) {
            throw new ValidationError('One or more selected classes no longer exist.');
        }
    }
    if (userIds.length) {
        const found = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true } });
        if (found.length !== userIds.length) {
            throw new ValidationError('One or more selected customers no longer exist.');
        }
    }

    const status = body.status === undefined || body.status === null || body.status === ''
        ? (existing?.status ?? PromoStatus.DRAFT)
        : oneOf(body.status, PROMO_SETTABLE_STATUSES, 'status');

    return {
        data: {
            code: finalCode,
            campaignName,
            description,
            status,
            discountType,
            percent,
            amountMinor,
            currency,
            maxDiscountMinor,
            minPurchaseMinor,
            startsAt,
            expiresAt,
            usageLimit,
            perUserLimit,
            budgetMinor,
            allowStacking: bool(body.allowStacking ?? false, 'allow stacking'),
            firstPurchaseOnly: bool(body.firstPurchaseOnly ?? false, 'first purchase only'),
            trialScope,
            customerScope,
            planScope,
            classScope,
            restoreOnRefund: bool(body.restoreOnRefund ?? false, 'restore on refund'),
        },
        planKeys: planScope === 'SELECTED' ? planKeys : [],
        batchIds: classScope === 'SELECTED' ? batchIds : [],
        userIds: customerScope === 'SELECTED' ? userIds : [],
    };
}

/** The columns `toCampaignView` reads, so callers can `include` exactly this. */
export type CampaignRow = Omit<
    Awaited<ReturnType<typeof prisma.promoCampaign.findUniqueOrThrow>>,
    'plans' | 'batches' | 'customers'
> & {
    plans: { planKey: string }[];
    batches: { batchId: string; batch: { name: string; planType: string } | null }[];
    customers: { userId: string; user: { name: string; email: string } | null }[];
};

export type CampaignView = {
    id: string;
    code: string;
    campaignName: string;
    description: string | null;
    status: string;
    effectiveStatus: string;
    discountType: string;
    percent: number | null;
    amount: number | null;
    currency: string;
    maxDiscount: number | null;
    minPurchase: number | null;
    startsAt: string | null;
    expiresAt: string | null;
    usageLimit: number | null;
    perUserLimit: number | null;
    budget: number | null;
    allowStacking: boolean;
    firstPurchaseOnly: boolean;
    trialScope: string;
    customerScope: string;
    planScope: string;
    classScope: string;
    restoreOnRefund: boolean;
    redeemedCount: number;
    liveHolds: number;
    remaining: number | null;
    discountGiven: number;
    revenue: number;
    heldDiscount: number;
    planKeys: string[];
    batches: { id: string; name: string; planType: string }[];
    customers: { id: string; name: string; email: string }[];
    createdByEmail: string | null;
    createdAt: string;
    updatedAt: string;
};

/**
 * One campaign as the dashboard wants it: minor units back to rupees, the derived
 * status beside the stored one, and a remaining-slot number that already subtracts
 * live holds — so "1 left" means one, not one-plus-stale-checkouts.
 *
 * `held` lets a list caller supply the per-campaign hold totals from one grouped
 * query instead of two round trips per row.
 */
export async function toCampaignView(
    row: CampaignRow,
    now = new Date(),
    held?: { count: number; discountMinor: number },
): Promise<CampaignView> {
    const liveHolds = held?.count ?? await prisma.promoReservation.count({
        where: { campaignId: row.id, status: 'RESERVED', expiresAt: { gt: now } },
    });
    let heldDiscountMinor = held?.discountMinor;
    if (heldDiscountMinor === undefined) {
        const agg = await prisma.promoReservation.aggregate({
            where: { campaignId: row.id, status: 'RESERVED', expiresAt: { gt: now } },
            _sum: { discountMinor: true },
        });
        heldDiscountMinor = agg._sum.discountMinor ?? 0;
    }
    const used = row.usageLimit == null ? null : row.redeemedCount + liveHolds;

    return {
        id: row.id,
        code: row.code,
        campaignName: row.campaignName,
        description: row.description,
        status: row.status,
        effectiveStatus: effectiveStatus(row, now),
        discountType: row.discountType,
        percent: row.percent,
        amount: row.amountMinor == null ? null : toMajor(row.amountMinor),
        currency: row.currency,
        maxDiscount: row.maxDiscountMinor == null ? null : toMajor(row.maxDiscountMinor),
        minPurchase: row.minPurchaseMinor == null ? null : toMajor(row.minPurchaseMinor),
        startsAt: row.startsAt ? row.startsAt.toISOString() : null,
        expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
        usageLimit: row.usageLimit,
        perUserLimit: row.perUserLimit,
        budget: row.budgetMinor == null ? null : toMajor(row.budgetMinor),
        allowStacking: row.allowStacking,
        firstPurchaseOnly: row.firstPurchaseOnly,
        trialScope: row.trialScope,
        customerScope: row.customerScope,
        planScope: row.planScope,
        classScope: row.classScope,
        restoreOnRefund: row.restoreOnRefund,
        redeemedCount: row.redeemedCount,
        liveHolds,
        remaining: used === null ? null : Math.max(0, row.usageLimit! - used),
        discountGiven: toMajor(row.discountSpentMinor),
        revenue: toMajor(row.revenueMinor),
        heldDiscount: toMajor(heldDiscountMinor),
        planKeys: row.plans.map((p) => p.planKey),
        batches: row.batches.map((b) => ({
            id: b.batchId,
            name: b.batch?.name ?? 'Removed batch',
            planType: b.batch?.planType ?? '',
        })),
        customers: row.customers.map((c) => ({
            id: c.userId,
            name: c.user?.name ?? 'Deleted account',
            email: c.user?.email ?? '',
        })),
        createdByEmail: row.createdByEmail,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

/** The include shape that produces a `CampaignRow`. */
export const CAMPAIGN_INCLUDE = {
    plans: { select: { planKey: true }, orderBy: { planKey: 'asc' } },
    batches: { select: { batchId: true, batch: { select: { name: true, planType: true } } }, orderBy: { batchId: 'asc' } },
    customers: { select: { userId: true, user: { select: { name: true, email: true } } }, orderBy: { userId: 'asc' } },
} as const;

/**
 * Unspent hold count + value for many campaigns at once, in two grouped queries.
 * The list and the export both need this per row; asking for it row-by-row would be
 * two round trips per campaign on a database where every round trip is a network hop.
 */
export async function holdTotalsByCampaign(
    campaignIds: string[],
    now = new Date(),
): Promise<Map<string, { count: number; discountMinor: number }>> {
    const held = new Map<string, { count: number; discountMinor: number }>();
    if (!campaignIds.length) return held;
    const where: Prisma.PromoReservationWhereInput = {
        campaignId: { in: campaignIds },
        status: 'RESERVED',
        expiresAt: { gt: now },
    };
    const [groups, sums] = await Promise.all([
        prisma.promoReservation.groupBy({ by: ['campaignId'], where, _count: { _all: true } }),
        prisma.promoReservation.groupBy({ by: ['campaignId'], where, _sum: { discountMinor: true } }),
    ]);
    for (const g of groups) held.set(g.campaignId, { count: g._count._all, discountMinor: 0 });
    for (const g of sums) {
        const entry = held.get(g.campaignId);
        if (entry) entry.discountMinor = g._sum.discountMinor ?? 0;
    }
    return held;
}

/**
 * The campaign table, paged and sorted, with holds folded in. Both the dashboard
 * list and the CSV export go through here so the two can never show different
 * numbers for the same filter.
 */
export async function listCampaignViews(
    where: Prisma.PromoCampaignWhereInput,
    opts: { page: number; pageSize: number; sort: string; desc: boolean },
    now = new Date(),
): Promise<CampaignView[]> {
    const rows = await prisma.promoCampaign.findMany({
        where,
        include: CAMPAIGN_INCLUDE,
        orderBy: { [opts.sort]: opts.desc ? 'desc' : 'asc' },
        skip: (opts.page - 1) * opts.pageSize,
        take: opts.pageSize,
    });
    const held = await holdTotalsByCampaign(rows.map((r) => r.id), now);
    return Promise.all(rows.map((r) => toCampaignView(r, now, held.get(r.id) ?? { count: 0, discountMinor: 0 })));
}

export type PromoAlert = {
    kind: 'EXPIRING' | 'USAGE_FULL' | 'BUDGET_WARN' | 'BUDGET_FULL';
    campaignId: string;
    code: string;
    campaignName: string;
    detail: string;
    /** ISO instant the campaign row last changed, so the strip can order by recency. */
    at: string;
};

/**
 * Campaigns the admin should act on: a code about to lapse, one that has quietly run
 * out of slots or budget while still being advertised, and one nearing the budget it
 * was given.
 *
 * Reads every non-archived campaign rather than the page on screen — an alert about a
 * campaign on page 3 is still an alert — and derives each one from the same columns
 * `effectiveStatus` uses, so the strip and the badges cannot disagree. Campaigns are
 * marketing objects that number in the dozens, so this stays a slim, relation-free
 * select; the alert needs nothing but the counters already on the row.
 */
export async function collectPromoAlerts(now = new Date()): Promise<PromoAlert[]> {
    const rows = await prisma.promoCampaign.findMany({
        where: { status: { not: 'ARCHIVED' } },
        select: {
            id: true,
            code: true,
            campaignName: true,
            status: true,
            expiresAt: true,
            usageLimit: true,
            redeemedCount: true,
            budgetMinor: true,
            discountSpentMinor: true,
            currency: true,
            updatedAt: true,
        },
        orderBy: { updatedAt: 'desc' },
    });

    const DAY = 86_400_000;
    const out: PromoAlert[] = [];
    for (const r of rows) {
        const base = { campaignId: r.id, code: r.code, campaignName: r.campaignName, at: r.updatedAt.toISOString() };
        const budget = r.budgetMinor;
        const spent = r.discountSpentMinor;
        const daysLeft = r.expiresAt ? Math.ceil((r.expiresAt.getTime() - now.getTime()) / DAY) : null;
        if (r.status === 'ACTIVE' && daysLeft != null && daysLeft >= 0 && daysLeft <= 7) {
            out.push({
                ...base, kind: 'EXPIRING',
                detail: daysLeft <= 1 ? 'expires within a day' : `expires in ${daysLeft} days`,
            });
        }
        if ((r.status === 'ACTIVE' || r.status === 'SCHEDULED') && r.usageLimit != null && r.redeemedCount >= r.usageLimit) {
            out.push({ ...base, kind: 'USAGE_FULL', detail: `all ${r.usageLimit} redemptions used` });
        } else if (budget != null && budget > 0 && spent >= budget) {
            out.push({
                ...base, kind: 'BUDGET_FULL',
                detail: `${formatPrice(toMajor(spent), r.currency)} of ${formatPrice(toMajor(budget), r.currency)} budget spent`,
            });
        } else if (r.status === 'ACTIVE' && budget != null && budget > 0 && spent >= budget * 0.8) {
            out.push({
                ...base, kind: 'BUDGET_WARN',
                detail: `${Math.round((spent / budget) * 100)}% of ${formatPrice(toMajor(budget), r.currency)} budget used`,
            });
        }
    }

    const rank = { BUDGET_FULL: 0, USAGE_FULL: 1, EXPIRING: 2, BUDGET_WARN: 3 } as const;
    return out.sort((a, b) => rank[a.kind] - rank[b.kind] || b.at.localeCompare(a.at));
}

type RedemptionRow = Omit<
    Awaited<ReturnType<typeof prisma.promoRedemption.findUniqueOrThrow>>,
    'campaign' | 'user' | 'payment'
> & {
    campaign: { campaignName: string };
    user: { name: string; email: string; phone: string | null } | null;
    payment: {
        id: string;
        status: string;
        amount: number;
        creditApplied: number;
        refereeDiscountApplied: number;
        refundedAmount: unknown;
        providerOrderId: string | null;
        providerPaymentId: string | null;
        createdAt: Date;
    } | null;
};

export const REDEMPTION_INCLUDE = {
    campaign: { select: { campaignName: true } },
    user: { select: { name: true, email: true, phone: true } },
    payment: {
        select: {
            id: true,
            status: true,
            amount: true,
            creditApplied: true,
            refereeDiscountApplied: true,
            refundedAmount: true,
            providerOrderId: true,
            providerPaymentId: true,
            createdAt: true,
        },
    },
} as const;

export type RedemptionView = {
    id: string;
    campaignId: string;
    campaignName: string;
    /** The code as it stood when this order was placed, not today's campaign code. */
    code: string;
    customer: { name: string; email: string; phone: string | null } | null;
    planKey: string | null;
    planType: string | null;
    discountType: string;
    percent: number | null;
    amount: number | null;
    maxDiscount: number | null;
    gross: number;
    discount: number;
    net: number;
    currency: string;
    status: string;
    redeemedAt: string;
    reversedAt: string | null;
    payment: {
        id: string;
        status: string;
        amount: number;
        creditApplied: number;
        refereeDiscountApplied: number;
        refunded: number;
        providerOrderId: string | null;
        providerPaymentId: string | null;
        createdAt: string;
    } | null;
};

/**
 * A redemption, straight from its own snapshot columns. Nothing here is joined back
 * onto the live campaign except the name, so editing a campaign — its discount, its
 * limits, even its code — cannot rewrite what a past order was actually charged.
 * That immutability is the whole reason PromoRedemption copies six fields at settle
 * time instead of reading them through the relation.
 */
export function toRedemptionView(row: RedemptionRow): RedemptionView {
    return {
        id: row.id,
        campaignId: row.campaignId,
        campaignName: row.campaign.campaignName,
        code: row.code,
        customer: row.user,
        planKey: row.planKey,
        planType: row.planType,
        discountType: row.discountType,
        percent: row.percent,
        amount: row.amountMinor == null ? null : toMajor(row.amountMinor),
        maxDiscount: row.maxDiscountMinor == null ? null : toMajor(row.maxDiscountMinor),
        gross: toMajor(row.grossMinor),
        discount: toMajor(row.discountMinor),
        net: toMajor(row.netMinor),
        currency: row.currency,
        status: row.status,
        redeemedAt: row.redeemedAt.toISOString(),
        reversedAt: row.reversedAt ? row.reversedAt.toISOString() : null,
        payment: row.payment
            ? {
                id: row.payment.id,
                status: row.payment.status,
                amount: row.payment.amount,
                creditApplied: row.payment.creditApplied,
                refereeDiscountApplied: row.payment.refereeDiscountApplied,
                // Decimal(7,2) arrives as a Decimal-ish value from Prisma, not a number.
                refunded: Number(row.payment.refundedAmount ?? 0),
                providerOrderId: row.payment.providerOrderId,
                providerPaymentId: row.payment.providerPaymentId,
                createdAt: row.payment.createdAt.toISOString(),
            }
            : null,
    };
}
