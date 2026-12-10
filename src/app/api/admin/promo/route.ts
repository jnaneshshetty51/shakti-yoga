import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin-auth';
import { auditAs } from '@/lib/audit';
import { Prisma, PromoStatus } from '@/generated/prisma/client';
import { handleValidationError, readJson } from '@/lib/validation';
import { CAMPAIGN_INCLUDE, PROMO_STATUSES, collectPromoAlerts, parseCampaignBody, toCampaignView } from '@/lib/promo-admin';
import { PROMO_RESERVATION_TTL_MS } from '@/lib/promo';

export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

/** Anything else in `sort` is ignored — this map *is* the allow-list. */
const SORTABLE: Record<string, string> = {
    code: 'code',
    campaignName: 'campaignName',
    status: 'status',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
    startsAt: 'startsAt',
    expiresAt: 'expiresAt',
    redeemedCount: 'redeemedCount',
    discountSpentMinor: 'discountSpentMinor',
    revenueMinor: 'revenueMinor',
};

/**
 * A status filter cannot simply match the `status` column: that column only ever
 * holds what an admin set, while the badge the table shows is `effectiveStatus`
 * (promo.ts), narrowed by the clock. The branches below reproduce the *time* half
 * of that derivation with column-vs-literal comparisons.
 *
 * The one case they cannot express is EXHAUSTED-by-limit, because that compares
 * `redeemedCount` against `usageLimit` — two columns — and Prisma has no operator
 * for it. An exhausted campaign therefore appears under "Active" in the filter
 * while its own row still reads EXHAUSTED. Filtering precisely would mean
 * re-implementing the whole list query in raw SQL for a rare case, so the badge is
 * the authority and this filter is the approximation; it never hides a campaign
 * that an admin set to ACTIVE.
 */
function statusWhere(status: string, now: Date): Prisma.PromoCampaignWhereInput {
    const withinWindow: Prisma.PromoCampaignWhereInput = {
        AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ],
    };
    switch (status) {
        case 'ACTIVE':
            return { status: 'ACTIVE', ...withinWindow };
        case 'SCHEDULED':
            return { status: { in: ['ACTIVE', 'SCHEDULED'] }, startsAt: { gt: now } };
        case 'EXPIRED':
            return {
                status: { not: 'ARCHIVED' },
                OR: [{ status: 'EXPIRED' }, { expiresAt: { lte: now } }],
            };
        case 'EXHAUSTED':
            return { status: 'EXHAUSTED' };
        default:
            return { status: status as PromoStatus };
    }
}

/** GET /api/admin/promo — the campaign table, server-side paged. */
export async function GET(request: Request) {
    if (!(await requireAdmin())) return forbidden();

    try {
        const url = new URL(request.url);
        const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
        const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(url.searchParams.get('pageSize')) || DEFAULT_PAGE_SIZE));
        const q = url.searchParams.get('q')?.trim();
        const statusParam = url.searchParams.get('status');
        const sortKey = SORTABLE[url.searchParams.get('sort') ?? ''] ?? 'createdAt';
        const desc = url.searchParams.get('dir') !== 'asc';
        const now = new Date();

        const where: Prisma.PromoCampaignWhereInput = {
            ...(statusParam && PROMO_STATUSES.includes(statusParam as PromoStatus)
                ? statusWhere(statusParam, now)
                : {}),
            ...(q
                ? {
                    OR: [
                        { code: { contains: q } },
                        { campaignName: { contains: q } },
                        { description: { contains: q } },
                        { createdByEmail: { contains: q } },
                    ],
                }
                : {}),
        };

        const [rows, totalCount, totals, redemptionCount, liveCount, alerts] = await Promise.all([
            prisma.promoCampaign.findMany({
                where,
                include: CAMPAIGN_INCLUDE,
                orderBy: { [sortKey]: desc ? 'desc' : 'asc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            prisma.promoCampaign.count({ where }),
            prisma.promoCampaign.aggregate({
                _sum: { discountSpentMinor: true, revenueMinor: true },
                _count: true,
            }),
            prisma.promoRedemption.count({ where: { status: 'ACTIVE' } }),
            // Programme-wide, not this page: "usable now" has to mean the same thing
            // here as it does on the CRM pulse tile.
            prisma.promoCampaign.count({
                where: {
                    status: 'ACTIVE',
                    AND: [
                        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
                        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
                    ],
                },
            }),
            // Programme-wide signals, not this page's rows: expiring, drained and
            // budget-heavy campaigns, so the dashboard can say what needs doing.
            collectPromoAlerts(now),
        ]);

        // Holds for every row on this page in two grouped queries, rather than the
        // four round trips per row that would otherwise be needed to keep
        // "remaining" honest.
        const ids = rows.map((r) => r.id);
        const holdWhere: Prisma.PromoReservationWhereInput = {
            campaignId: { in: ids },
            status: 'RESERVED',
            expiresAt: { gt: now },
        };
        const holdGroups = ids.length
            ? await prisma.promoReservation.groupBy({ by: ['campaignId'], where: holdWhere, _count: { _all: true } })
            : [];
        const holdSums = ids.length
            ? await prisma.promoReservation.groupBy({ by: ['campaignId'], where: holdWhere, _sum: { discountMinor: true } })
            : [];
        const heldBy = new Map<string, { count: number; discountMinor: number }>();
        for (const g of holdGroups) heldBy.set(g.campaignId, { count: g._count._all, discountMinor: 0 });
        for (const g of holdSums) {
            const entry = heldBy.get(g.campaignId);
            if (entry) entry.discountMinor = g._sum.discountMinor ?? 0;
        }

        const campaigns = await Promise.all(
            rows.map((row) => toCampaignView(row, now, heldBy.get(row.id) ?? { count: 0, discountMinor: 0 })),
        );

        const minorToMajor = (minor: number | null) => Math.round(minor ?? 0) / 100;
        return NextResponse.json({
            campaigns,
            alerts,
            totalCount,
            page,
            pageSize,
            sort: sortKey,
            dir: desc ? 'desc' : 'asc',
            // Programme-wide, deliberately ignoring the table's own search/filter —
            // the same convention the other admin dashboards use.
            stats: {
                campaigns: totals._count ?? 0,
                usable: liveCount,
                redemptions: redemptionCount,
                discountGiven: minorToMajor(totals._sum.discountSpentMinor),
                revenue: minorToMajor(totals._sum.revenueMinor),
            },
        });
    } catch (error) {
        return handleValidationError(error);
    }
}

/** POST /api/admin/promo — create a campaign. */
export async function POST(request: Request) {
    const admin = await requireAdmin();
    if (!admin) return forbidden();
    const audit = auditAs(admin, request);

    try {
        const body = await readJson(request);
        const draft = await parseCampaignBody(body);

        const created = await prisma.promoCampaign.create({
            data: {
                ...draft.data,
                createdById: admin.id,
                createdByEmail: admin.email,
                // Targets are separate INSERTs after the campaign row (D1 runs the
                // nested writes one at a time). If one fails the campaign survives
                // with partial scoping, which fails *closed*: a SELECTED scope with
                // no matching rows can only ever deny, never over-discount. The edit
                // form re-reads and rewrites the lists.
                plans: { create: draft.planKeys.map((planKey) => ({ planKey })) },
                batches: { create: draft.batchIds.map((batchId) => ({ batchId })) },
                customers: { create: draft.userIds.map((userId) => ({ userId })) },
            },
            include: CAMPAIGN_INCLUDE,
        }).catch(async (err: unknown) => {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                throw new Response('', { status: 409 });
            }
            throw err;
        });

        await audit({
            action: 'promo.create',
            entity: 'PromoCampaign',
            entityId: created.id,
            after: {
                code: created.code,
                campaignName: created.campaignName,
                status: created.status,
                discountType: created.discountType,
                percent: created.percent,
                amountMinor: created.amountMinor,
                currency: created.currency,
                usageLimit: created.usageLimit,
                perUserLimit: created.perUserLimit,
                budgetMinor: created.budgetMinor,
                startsAt: created.startsAt?.toISOString() ?? null,
                expiresAt: created.expiresAt?.toISOString() ?? null,
                planKeys: draft.planKeys,
                batchIds: draft.batchIds,
                customerCount: draft.userIds.length,
            },
        });

        return NextResponse.json({
            campaign: await toCampaignView(created),
            reservationTtlSeconds: Math.round(PROMO_RESERVATION_TTL_MS / 1000),
        }, { status: 201 });
    } catch (error) {
        if (error instanceof Response && error.status === 409) {
            return NextResponse.json({ error: 'That code is already taken by another campaign.' }, { status: 409 });
        }
        return handleValidationError(error);
    }
}
