import { prisma, getDb } from '@/lib/prisma';
import { getPlan } from '@/lib/pricing';
import { syncSubscriptionState, hasLiveAccess } from '@/lib/subscription';
import type { Prisma, PlanType, Role } from '@/generated/prisma/client';

const TIER_BY_PLAN_TYPE: Record<PlanType, string> = {
    EVERYDAY_YOGA: 'everyday',
    YOGA_THERAPY: 'therapy',
    STARTER: 'starter',
    FAMILY: 'family',
    TRIAL: 'trial',
};
const TIER_BY_ROLE: Partial<Record<Role, string>> = {
    MEMBER_EVERYDAY: 'everyday',
    MEMBER_STARTER: 'starter',
    MEMBER_THERAPY: 'therapy',
    TRIAL: 'trial',
};

/**
 * Ids of Content rows whose JSON-array column (tags / audience) holds `value`.
 * SQLite has no list columns and Prisma can't filter inside a JSON array, so
 * this uses json_each; callers filter with `{ id: { in: ids } }`.
 */
export async function contentIdsWithListValue(column: 'tags' | 'audience', value: string): Promise<string[]> {
    const { results } = await getDb()
        .prepare(`SELECT c."id" FROM "Content" c, json_each(c."${column}") j WHERE j.value = ?`)
        .bind(value)
        .all<{ id: string }>();
    return results.map((r) => r.id);
}

export const PLAN_TIERS = ['starter', 'everyday', 'family', 'therapy', 'trial'];

/** The plan tier a member counts as for content targeting, or null. */
export async function memberTier(userId: string | null): Promise<string | null> {
    if (!userId) return null;
    const now = new Date();
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, subscription: { select: { planKey: true, planType: true, status: true, renewalDate: true } } },
    });
    if (!user) return null;

    const sub = user.subscription;
    const live = hasLiveAccess(sub, now);
    if (live && sub) {
        if (sub.planKey) return getPlan(sub.planKey).tier;
        return TIER_BY_PLAN_TYPE[sub.planType] ?? null;
    }

    // `user.role` can be stale here — nothing on the content-read path calls
    // syncSubscriptionState, so a lapsed subscription's role fallback could
    // otherwise keep granting membership-gated content indefinitely until the
    // user happens to hit login/`/api/auth/me`/`/api/me/home`. Reconcile it
    // before trusting it for a tier.
    const role = await syncSubscriptionState(userId, user.role);
    return TIER_BY_ROLE[role] ?? null;
}

/**
 * A Content `where` fragment enforcing both scheduling (hides expired items)
 * and membership gating (`access`, narrowed by `audience` when `access` is
 * MEMBERSHIP_REQUIRED). This is the server-side enforcement point — access is
 * never just hidden client-side. Callers: every read path that lists or
 * fetches Content (feed, home, saved, the public [id]/[slug] route, and the
 * practice-type list/detail routes which query Content under the hood).
 */
export async function audienceWhere(userId: string | null): Promise<Prisma.ContentWhereInput> {
    const now = new Date();
    const notExpired: Prisma.ContentWhereInput = {
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    };

    const tier = await memberTier(userId);
    const tierIds = tier ? await contentIdsWithListValue('audience', tier) : [];
    const accessOk: Prisma.ContentWhereInput = {
        OR: [
            { access: 'PUBLIC' },
            ...(userId ? [{ access: 'ACCOUNT_REQUIRED' as const }] : []),
            ...(tier
                ? [{ access: 'MEMBERSHIP_REQUIRED' as const, OR: [{ audience: { equals: [] } }, { id: { in: tierIds } }] }]
                : []),
            ...(tier === 'therapy' ? [{ access: 'THERAPY_ONLY' as const }] : []),
        ],
    };

    return { AND: [notExpired, accessOk] };
}

/** Whether a single already-fetched Content row is visible to this caller — for a single-item route where a full query filter isn't available (e.g. after a lookup by slug). */
export async function canAccessContent(
    userId: string | null,
    row: { access: string; audience: string[]; expiresAt: Date | null },
): Promise<boolean> {
    if (row.expiresAt && row.expiresAt <= new Date()) return false;
    if (row.access === 'PUBLIC') return true;
    if (row.access === 'ACCOUNT_REQUIRED') return !!userId;
    const tier = await memberTier(userId);
    if (row.access === 'THERAPY_ONLY') return tier === 'therapy';
    if (row.access === 'MEMBERSHIP_REQUIRED') return !!tier && (row.audience.length === 0 || row.audience.includes(tier));
    return false;
}
