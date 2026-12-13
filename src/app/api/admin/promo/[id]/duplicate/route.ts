import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin-auth';
import { auditAs } from '@/lib/audit';
import { Prisma } from '@/generated/prisma/client';
import { handleValidationError, readJson } from '@/lib/validation';
import { CAMPAIGN_INCLUDE, toCampaignView } from '@/lib/promo-admin';
import { generatePromoCode, normalizeCode } from '@/lib/promo';

export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

/**
 * POST /api/admin/promo/[id]/duplicate — clone a campaign's *configuration* as a
 * fresh DRAFT with a new code.
 *
 * Deliberately not a copy of everything: counters start at zero and no redemption or
 * hold is carried over, because those are the record of who was charged what under
 * the original code. Reusing the original code would do the same damage from the
 * other side — two campaigns answering to one code that customers already quoted.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const admin = await requireAdmin();
    if (!admin) return forbidden();
    const audit = auditAs(admin, request);

    try {
        const { id } = await params;
        const body = await readJson(request).catch(() => ({} as Record<string, unknown>));

        const source = await prisma.promoCampaign.findUnique({ where: { id }, include: CAMPAIGN_INCLUDE });
        if (!source) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });

        const wanted = normalizeCode(body.code ?? '');
        let code = wanted;
        if (!code) {
            for (let attempt = 0; attempt < 8 && !code; attempt += 1) {
                const candidate = generatePromoCode();
                const clash = await prisma.promoCampaign.findFirst({ where: { code: candidate }, select: { id: true } });
                if (!clash) code = candidate;
            }
        }
        if (!code) return NextResponse.json({ error: 'Every generated code collided — type one in.' }, { status: 409 });

        const created = await prisma.promoCampaign.create({
            data: {
                code,
                campaignName: String(body.campaignName ?? `${source.campaignName} (copy)`).slice(0, 80),
                description: source.description,
                status: 'DRAFT',
                discountType: source.discountType,
                percent: source.percent,
                amountMinor: source.amountMinor,
                currency: source.currency,
                maxDiscountMinor: source.maxDiscountMinor,
                minPurchaseMinor: source.minPurchaseMinor,
                startsAt: source.startsAt,
                expiresAt: source.expiresAt,
                usageLimit: source.usageLimit,
                perUserLimit: source.perUserLimit,
                budgetMinor: source.budgetMinor,
                allowStacking: source.allowStacking,
                firstPurchaseOnly: source.firstPurchaseOnly,
                trialScope: source.trialScope,
                customerScope: source.customerScope,
                planScope: source.planScope,
                classScope: source.classScope,
                restoreOnRefund: source.restoreOnRefund,
                createdById: admin.id,
                createdByEmail: admin.email,
                plans: { create: source.plans.map((p) => ({ planKey: p.planKey })) },
                batches: { create: source.batches.map((b) => ({ batchId: b.batchId })) },
                customers: { create: source.customers.map((c) => ({ userId: c.userId })) },
            },
            include: CAMPAIGN_INCLUDE,
        }).catch(async (err: unknown) => {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                throw new Response('', { status: 409 });
            }
            throw err;
        });

        await audit({
            action: 'promo.duplicate',
            entity: 'PromoCampaign',
            entityId: created.id,
            before: { sourceId: source.id, sourceCode: source.code },
            after: { code: created.code, campaignName: created.campaignName, status: 'DRAFT' },
        });

        return NextResponse.json({ campaign: await toCampaignView(created) }, { status: 201 });
    } catch (error) {
        if (error instanceof Response && error.status === 409) {
            return NextResponse.json({ error: 'That code is already taken by another campaign.' }, { status: 409 });
        }
        return handleValidationError(error);
    }
}
