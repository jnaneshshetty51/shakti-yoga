import { isReplaceableFreeTrial } from '@/lib/subscription-trial';
import { prisma } from '@/lib/prisma';
import { issueSession, mapDatabaseRole, setSessionCookie } from '@/lib/auth';
import { type PlanConfig, type Region, priceFor } from '@/lib/pricing';
import { grantCycleCredits } from '@/lib/sessionCredits';
import { Role, SubscriptionStatus } from '@/generated/prisma/client';

/**
 * Thrown by activatePlan() when a user already has a live subscription on a
 * different billing provider — see the guard in activatePlan for why.
 */
export class SubscriptionProviderConflictError extends Error {
    constructor(public existingProvider: string) {
        super(`This account already has an active subscription billed via ${existingProvider}.`);
        this.name = 'SubscriptionProviderConflictError';
    }
}

/**
 * The single, authoritative "does this subscription still entitle its owner to
 * anything" check — matches syncSubscriptionState's own grace-period rule
 * below: CANCELLED and PAUSED both keep access until `renewalDate` (pausing
 * stops recurring billing the same as cancelling does, it just offers a
 * Resume button before the date passes — neither should cut access off
 * immediately). Content access (lib/content-audience.ts) and group-class
 * access (lib/class-access.ts) both delegate to this so they can never
 * disagree with each other or with syncSubscriptionState about who still has
 * access — they previously each had their own slightly different status
 * list, which let a PAUSED member keep content access while being told their
 * membership had "expired" when trying to join a class.
 */
export const LIVE_ACCESS_STATUSES: SubscriptionStatus[] = [
    SubscriptionStatus.ACTIVE,
    SubscriptionStatus.TRIAL,
    SubscriptionStatus.PAUSED,
    SubscriptionStatus.CANCELLED,
];

export function hasLiveAccess(
    sub: { status: SubscriptionStatus; renewalDate: Date } | null | undefined,
    now: Date = new Date(),
): boolean {
    if (!sub) return false;
    return LIVE_ACCESS_STATUSES.includes(sub.status) && sub.renewalDate.getTime() > now.getTime();
}

/**
 * Whether to invite an account to the free trial class. This drives an
 * invitation only — no purchase, booking or payment path reads it, because
 * buying a membership has never required a trial.
 */
export function trialInviteEligible(
    user: { trialStartedAt: Date | null; subscription?: { status: SubscriptionStatus; renewalDate: Date } | null },
    mappedRole: string,
): boolean {
    return mappedRole === 'visitor' && !user.trialStartedAt && !hasLiveAccess(user.subscription);
}

/**
 * Lazily expire a user's subscription: if it is CANCELLED or already EXPIRED and
 * the renewal date has passed, mark it EXPIRED and drop the user back to VISITOR.
 * Safe to call on every auth check — it only writes when something actually changed.
 * Returns the (possibly updated) role in DB-enum form.
 */
export async function syncSubscriptionState(userId: string, currentRole: Role): Promise<Role> {
    if (currentRole === 'VISITOR' || currentRole === 'SUPER_ADMIN' || currentRole === 'STAFF_ADMIN' || currentRole === 'TEACHER') {
        return currentRole;
    }

    const sub = await prisma.subscription.findUnique({ where: { userId } });
    if (!sub) return currentRole;

    // Family seat: if the plan owner's subscription is no longer live, the seat
    // collapses with it — drop this member back to VISITOR immediately.
    if (sub.familyOwnerId) {
        const owner = await prisma.subscription.findUnique({
            where: { userId: sub.familyOwnerId },
            select: { status: true, renewalDate: true },
        });
        const ownerLive =
            owner != null &&
            owner.renewalDate.getTime() > Date.now() &&
            (owner.status === SubscriptionStatus.ACTIVE || owner.status === SubscriptionStatus.CANCELLED);
        if (!ownerLive) {
            await prisma.$transaction([
                prisma.subscription.update({ where: { userId }, data: { status: SubscriptionStatus.EXPIRED } }),
                prisma.user.update({ where: { id: userId }, data: { role: Role.VISITOR } }),
            ]);
            return Role.VISITOR;
        }
    }

    const pastDue = sub.renewalDate.getTime() < Date.now();
    // A cancelled, paused, or lapsed-trial subscription all drop to VISITOR
    // once the paid-through / trial date passes — pausing stops recurring
    // billing the same as cancelling does, it just offers a Resume button
    // before the date passes. EXPIRED means we already did this.
    const shouldExpire = pastDue && (
        sub.status === SubscriptionStatus.CANCELLED ||
        sub.status === SubscriptionStatus.PAUSED ||
        sub.status === SubscriptionStatus.TRIAL
    );
    const alreadyExpiredButStillPaid = sub.status === SubscriptionStatus.EXPIRED;

    if (!shouldExpire && !alreadyExpiredButStillPaid) {
        return currentRole;
    }

    await prisma.$transaction([
        prisma.subscription.update({
            where: { userId },
            data: { status: SubscriptionStatus.EXPIRED },
        }),
        prisma.user.update({
            where: { id: userId },
            data: { role: Role.VISITOR },
        }),
    ]);

    return Role.VISITOR;
}

/**
 * Activate a plan for a user: set their role, grant therapy credits, upsert the
 * subscription with a fresh renewal date (plan.renewalDays out), and re-issue the
 * session cookie so the new role/permissions take effect immediately.
 */
export async function activatePlan(
    userId: string,
    plan: PlanConfig,
    opts: {
        recurring?: boolean;
        subscriptionId?: string;
        renewalDate?: Date;
        region?: Region;
        /** 'manual' = an admin-recorded cash/UPI/bank-transfer activation — never auto-charged on renewal. */
        provider?: 'razorpay' | 'apple' | 'google' | 'manual';
        store?: 'app_store' | 'play_store' | null;
        familyOwnerId?: string | null;
        /** override amount/currency (e.g. from a store receipt) */
        amount?: number;
        currency?: string;
        /** skip re-issuing the session cookie — set when an admin activates a plan for another user */
        skipCookie?: boolean;
        /** selected ClassBatch id from checkout — assigned as Subscription.currentBatchId */
        batchId?: string | null;
    } = {},
) {
    const isTrial = plan.interval === 'trial';
    const price = priceFor(plan, opts.region ?? 'IN');
    const amount = opts.amount ?? price.amount;
    const currency = opts.currency ?? price.currency;

    // Referral credit is a ₹ wallet redeemed at checkout time (see lib/referral.ts
    // previewCheckoutDiscount/consumeCheckoutDiscount) — activation itself no
    // longer grants bonus days.
    const renewalDate = opts.renewalDate ?? (() => {
        const d = new Date();
        d.setDate(d.getDate() + (plan.renewalDays || 30));
        return d;
    })();

    // Capped group-class plans (monthly Everyday / Family) open a fresh
    // session-credit window on every activation and renewal — no rollover.
    // Uncapped plans clear the field so an upgrade from monthly → annual drops
    // the cap immediately.
    const capped = plan.sessionsPerCycle != null;
    const currentCycleStart = capped ? new Date() : null;

    const existingUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
    });
    const isAdmin = existingUser?.role === Role.SUPER_ADMIN || existingUser?.role === Role.STAFF_ADMIN;

    // Subscription.userId is unique — activation always upserts a single row,
    // unconditionally overwriting provider/store/billingProviderId. A member
    // switching providers while an existing subscription is still live would
    // silently clobber the other provider's billing id, breaking that
    // provider's webhook lookup and clearing any family-seat link. A free
    // Shakti trial has no paid billing agreement and can be replaced.
    const incomingProvider = opts.provider ?? 'razorpay';
    const existing = await prisma.subscription.findUnique({
        where: { userId }, select: { provider: true, status: true, planType: true, planKey: true, recurring: true, billingProviderId: true, familyOwnerId: true },
    });
    const isFreeTrial = isReplaceableFreeTrial(existing);
    if (existing && existing.provider !== incomingProvider && existing.status !== SubscriptionStatus.EXPIRED && !isFreeTrial) {
        throw new SubscriptionProviderConflictError(existing.provider);
    }

    const user = await prisma.user.update({
        where: { id: userId },
        data: {
            ...(isAdmin ? {} : { role: plan.role }),
            ...(plan.credits > 0 ? { credits: { increment: plan.credits } } : {}),
            ...(isTrial ? { trialStartedAt: new Date() } : {}),
        },
    });

    const subFields = {
        planType: plan.dbPlanType,
        planKey: plan.key,
        interval: plan.interval,
        amount,
        currency,
        status: plan.subscriptionStatus,
        renewalDate,
        currentCycleStart,
        provider: opts.provider ?? 'razorpay',
        store: opts.store ?? null,
        recurring: opts.recurring ?? false,
        familyOwnerId: opts.familyOwnerId ?? null,
        ...(opts.subscriptionId ? { billingProviderId: opts.subscriptionId } : {}),
        ...(opts.batchId ? { currentBatchId: opts.batchId } : {}),
    };

    await prisma.subscription.upsert({
        where: { userId },
        create: { userId, ...subFields },
        update: subFields,
    });

    if (capped && currentCycleStart) {
        await grantCycleCredits(userId, plan, currentCycleStart);
    }

    const mappedRole = mapDatabaseRole(user.role);

    if (!opts.skipCookie) {
        await setSessionCookie(await issueSession(user));
    }

    return { user, mappedRole };
}
