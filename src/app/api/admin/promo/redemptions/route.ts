import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin-auth';
import { Prisma } from '@/generated/prisma/client';
import { handleValidationError, isoDate, oneOf } from '@/lib/validation';
import { REDEMPTION_INCLUDE, toRedemptionView } from '@/lib/promo-admin';

export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

/**
 * GET /api/admin/promo/redemptions — the redemption ledger across every campaign.
 *
 * Each row is read out of the redemption's own snapshot columns, so this is the
 * record of what customers were actually charged: editing or archiving a campaign
 * afterwards cannot rewrite a single line here.
 */
export async function GET(request: Request) {
    if (!(await requireAdmin())) return forbidden();

    try {
        const url = new URL(request.url);
        const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
        const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(url.searchParams.get('pageSize')) || DEFAULT_PAGE_SIZE));
        const campaignId = url.searchParams.get('campaignId')?.trim();
        const code = url.searchParams.get('code')?.trim();
        const q = url.searchParams.get('q')?.trim();
        const status = url.searchParams.get('status');
        const from = url.searchParams.get('from');
        const to = url.searchParams.get('to');

        const where: Prisma.PromoRedemptionWhereInput = {};
        if (campaignId) where.campaignId = campaignId;
        if (code) where.code = code.toUpperCase();
        if (status) where.status = oneOf(status, ['ACTIVE', 'REVERSED'] as const, 'status');
        if (q) {
            where.user = {
                OR: [
                    { name: { contains: q } },
                    { email: { contains: q } },
                    { phone: { contains: q } },
                ],
            };
        }
        if (from || to) {
            where.redeemedAt = {
                ...(from ? { gte: isoDate(from, 'from date') } : {}),
                ...(to ? { lte: isoDate(to, 'to date') } : {}),
            };
        }

        const [rows, totalCount, sums] = await Promise.all([
            prisma.promoRedemption.findMany({
                where,
                include: REDEMPTION_INCLUDE,
                orderBy: { redeemedAt: 'desc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            prisma.promoRedemption.count({ where }),
            prisma.promoRedemption.aggregate({ where, _sum: { grossMinor: true, discountMinor: true, netMinor: true } }),
        ]);

        return NextResponse.json({
            redemptions: rows.map(toRedemptionView),
            totalCount,
            page,
            pageSize,
            // For the filtered set, not programme-wide: this is the table's own footer.
            totals: {
                gross: (sums._sum.grossMinor ?? 0) / 100,
                discount: (sums._sum.discountMinor ?? 0) / 100,
                net: (sums._sum.netMinor ?? 0) / 100,
            },
        });
    } catch (error) {
        return handleValidationError(error);
    }
}
