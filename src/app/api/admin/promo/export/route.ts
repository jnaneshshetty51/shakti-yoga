import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin-auth';
import { auditAs } from '@/lib/audit';
import { Prisma } from '@/generated/prisma/client';
import { PROMO_STATUSES, REDEMPTION_INCLUDE, holdTotalsByCampaign, toCampaignView, toRedemptionView } from '@/lib/promo-admin';

export const dynamic = 'force-dynamic';

/** Same escaping the leads export uses: a campaign name with a comma must not split a column. */
type Row = Record<string, string | number | null>;

function toCsv(rows: Row[]): string {
    if (rows.length === 0) return '';
    const headers = Object.keys(rows[0]);
    const esc = (v: string | number | null) => {
        const s = v == null ? '' : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}

const stamp = (d: string | null) => (d ? d.slice(0, 16).replace('T', ' ') : ''); // ISO → "YYYY-MM-DD HH:MM" (UTC)
const money = (n: number | null) => (n == null ? '' : n.toFixed(2));
const yesNo = (b: boolean) => (b ? 'Yes' : 'No');

const MAX_ROWS = 5000;

/**
 * GET /api/admin/promo/export?kind=campaigns|redemptions
 *
 * Redemptions export straight from the snapshot columns, so the file is a record of
 * what each customer was charged at the time — the same reason the on-screen table
 * cannot be rewritten by a later campaign edit.
 */
export async function GET(request: Request) {
    const admin = await requireAdmin();
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const audit = auditAs(admin, request);

    try {
        const url = new URL(request.url);
        const kind = url.searchParams.get('kind') === 'redemptions' ? 'redemptions' : 'campaigns';
        const campaignId = url.searchParams.get('campaignId')?.trim();
        const statusParam = url.searchParams.get('status');
        const q = url.searchParams.get('q')?.trim();
        const now = new Date();

        let csv = '';
        let rowCount = 0;

        if (kind === 'campaigns') {
            const where: Prisma.PromoCampaignWhereInput = {
                ...(statusParam && PROMO_STATUSES.includes(statusParam as never) ? { status: statusParam as never } : {}),
                ...(q
                    ? { OR: [{ code: { contains: q } }, { campaignName: { contains: q } }, { createdByEmail: { contains: q } }] }
                    : {}),
            };
            const rows = await prisma.promoCampaign.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                take: MAX_ROWS,
                include: {
                    plans: { select: { planKey: true } },
                    batches: { select: { batchId: true, batch: { select: { name: true, planType: true } } } },
                    customers: { select: { userId: true, user: { select: { name: true, email: true } } } },
                },
            });
            const held = await holdTotalsByCampaign(rows.map((r) => r.id), now);
            const views = await Promise.all(rows.map((r) => toCampaignView(r as never, now, held.get(r.id))));
            csv = toCsv(views.map((c) => ({
                Code: c.code,
                Campaign: c.campaignName,
                Status: c.status,
                EffectiveStatus: c.effectiveStatus,
                DiscountType: c.discountType,
                Percent: c.percent ?? '',
                Amount: money(c.amount),
                Currency: c.currency,
                MaxDiscount: money(c.maxDiscount),
                MinPurchase: money(c.minPurchase),
                StartsAt: stamp(c.startsAt),
                ExpiresAt: stamp(c.expiresAt),
                UsageLimit: c.usageLimit ?? 'Unlimited',
                Redemptions: c.redeemedCount,
                OpenHolds: c.liveHolds,
                Remaining: c.remaining ?? 'Unlimited',
                PerUserLimit: c.perUserLimit ?? 'Unlimited',
                Budget: money(c.budget),
                DiscountGiven: money(c.discountGiven),
                RevenueGenerated: money(c.revenue),
                GrossValue: money((c.discountGiven ?? 0) + (c.revenue ?? 0)),
                AllowStacking: yesNo(c.allowStacking),
                FirstPurchaseOnly: yesNo(c.firstPurchaseOnly),
                TrialScope: c.trialScope,
                CustomerScope: c.customerScope,
                PlanScope: c.planScope,
                ClassScope: c.classScope,
                Plans: c.planKeys.join(' | '),
                Classes: c.batches.map((b) => b.name).join(' | '),
                Customers: c.customers.length,
                RestoreOnRefund: yesNo(c.restoreOnRefund),
                CreatedBy: c.createdByEmail ?? '',
                CreatedAt: stamp(c.createdAt),
                UpdatedAt: stamp(c.updatedAt),
                Description: c.description ?? '',
            })));
            rowCount = views.length;
        } else {
            const rows = await prisma.promoRedemption.findMany({
                where: campaignId ? { campaignId } : {},
                orderBy: { redeemedAt: 'desc' },
                take: MAX_ROWS,
                include: REDEMPTION_INCLUDE,
            });
            const views = rows.map(toRedemptionView);
            csv = toCsv(views.map((r) => ({
                RedeemedAt: stamp(r.redeemedAt),
                Code: r.code,
                Campaign: r.campaignName,
                Customer: r.customer?.name ?? '',
                Email: r.customer?.email ?? '',
                Phone: r.customer?.phone ?? '',
                Plan: r.planKey ?? r.planType ?? '',
                DiscountType: r.discountType,
                Percent: r.percent ?? '',
                FixedAmount: money(r.amount),
                Currency: r.currency,
                GrossValue: money(r.gross),
                DiscountGiven: money(r.discount),
                NetRevenue: money(r.net),
                Status: r.status,
                ReversedAt: stamp(r.reversedAt),
                PaymentId: r.payment?.id ?? '',
                PaymentStatus: r.payment?.status ?? '',
                ProviderPaymentId: r.payment?.providerPaymentId ?? '',
                Refunded: money(r.payment?.refunded ?? 0),
                ReferralCredit: money(r.payment?.creditApplied ?? 0),
            })));
            rowCount = views.length;
        }

        await audit({
            action: 'promo.export',
            entity: 'PromoCampaign',
            entityId: campaignId ?? null,
            after: { kind, rows: rowCount },
        });

        const filename = `shakti-promo-${kind}-export-${now.toISOString().slice(0, 10)}.csv`;
        return new NextResponse(csv, {
            status: 200,
            headers: {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': `attachment; filename="${filename}"`,
                'Cache-Control': 'no-store',
            },
        });
    } catch (error) {
        console.error('Promo export error:', error);
        return NextResponse.json({ error: 'Export failed. Please try again.' }, { status: 500 });
    }
}
