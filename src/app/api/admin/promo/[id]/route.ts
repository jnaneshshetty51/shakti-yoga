import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin-auth';
import { auditAs } from '@/lib/audit';
import { Prisma } from '@/generated/prisma/client';
import { handleValidationError, readJson } from '@/lib/validation';
import {
    CAMPAIGN_INCLUDE,
    PROMO_SETTABLE_STATUSES,
    REDEMPTION_INCLUDE,
    parseCampaignBody,
    toCampaignView,
    toRedemptionView,
} from '@/lib/promo-admin';
import { sweepExpiredPromoHolds } from '@/lib/promo';

export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

/** The campaign fields the audit entry records a change against. */
const AUDITED_FIELDS = [
    'code', 'campaignName', 'status', 'discountType', 'percent', 'amountMinor', 'currency',
    'maxDiscountMinor', 'minPurchaseMinor', 'startsAt', 'expiresAt', 'usageLimit', 'perUserLimit',
    'budgetMinor', 'allowStacking', 'firstPurchaseOnly', 'trialScope', 'customerScope',
    'planScope', 'classScope', 'restoreOnRefund', 'description',
] as const;

type AuditedField = typeof AUDITED_FIELDS[number];

function changedFields(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
): Partial<Record<AuditedField, { from: unknown; to: unknown }>> {
    const stamp = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
    const diff: Partial<Record<AuditedField, { from: unknown; to: unknown }>> = {};
    for (const key of AUDITED_FIELDS) {
        if (stamp(before[key]) !== stamp(after[key])) {
            diff[key] = { from: stamp(before[key]) ?? null, to: stamp(after[key]) ?? null };
        }
    }
    return diff;
}

/**
 * GET /api/admin/promo/[id] — one campaign, its redemption history and its open
 * holds. The redemptions come from their own snapshot columns, so this view shows
 * what each customer was actually charged even after the campaign is edited.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
    if (!(await requireAdmin())) return forbidden();

    try {
        const { id } = await params;
        const url = new URL(request.url);
        const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize')) || 25));
        const now = new Date();

        const campaign = await prisma.promoCampaign.findUnique({ where: { id }, include: CAMPAIGN_INCLUDE });
        if (!campaign) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });

        const [redemptions, redemptionTotal, holds, audit] = await Promise.all([
            prisma.promoRedemption.findMany({
                where: { campaignId: id },
                include: REDEMPTION_INCLUDE,
                orderBy: { redeemedAt: 'desc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            prisma.promoRedemption.count({ where: { campaignId: id } }),
            prisma.promoReservation.findMany({
                where: { campaignId: id, status: 'RESERVED', expiresAt: { gt: now } },
                include: { user: { select: { name: true, email: true } } },
                orderBy: { expiresAt: 'asc' },
                take: 50,
            }),
            prisma.auditLog.findMany({
                where: { entity: 'PromoCampaign', entityId: id },
                orderBy: { createdAt: 'desc' },
                take: 25,
                select: { id: true, action: true, actorEmail: true, before: true, after: true, ip: true, createdAt: true },
            }),
        ]);

        return NextResponse.json({
            campaign: await toCampaignView(campaign, now),
            redemptions: redemptions.map(toRedemptionView),
            redemptionTotal,
            page,
            pageSize,
            holds: holds.map((h) => ({
                id: h.id,
                customer: h.user,
                paymentId: h.paymentId,
                gross: h.grossMinor / 100,
                discount: h.discountMinor / 100,
                net: h.netMinor / 100,
                expiresAt: h.expiresAt.toISOString(),
            })),
            audit,
        });
    } catch (error) {
        return handleValidationError(error);
    }
}

/**
 * PATCH /api/admin/promo/[id]
 *   { action: "activate" | "pause" | "archive" | "resume" }  — quick status move
 *   { action: "sweep" }                                     — release timed-out holds
 *   { ...campaign fields }                                  — full edit
 *
 * Every successful write is audited with the fields that actually changed, which is
 * what requirement "an audit log of every admin action with identity, timestamp and
 * changes made" needs — the before/after pair, not just "someone saved".
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const admin = await requireAdmin();
    if (!admin) return forbidden();
    const audit = auditAs(admin, request);

    try {
        const { id } = await params;
        const body = await readJson(request);
        const action = typeof body.action === 'string' ? body.action : '';

        if (action) return applyAction(id, action, body, audit);

        const before = await prisma.promoCampaign.findUnique({ where: { id } });
        if (!before) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });

        const draft = await parseCampaignBody(body, { existingId: id });

        const updated = await prisma.promoCampaign.update({
            where: { id },
            data: draft.data,
            include: CAMPAIGN_INCLUDE,
        }).catch(async (err: unknown) => {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                throw new Response('', { status: 409 });
            }
            throw err;
        });

        // Target lists are rewritten, not merged. On D1 these are separate
        // statements, so order them to fail closed: clear first, then re-add. If a
        // create dies partway the campaign ends up with *fewer* eligible plans /
        // classes / customers, which denies checkouts instead of over-discounting.
        await prisma.$transaction([
            prisma.promoPlanTarget.deleteMany({ where: { campaignId: id } }),
            prisma.promoBatchTarget.deleteMany({ where: { campaignId: id } }),
            prisma.promoCustomerTarget.deleteMany({ where: { campaignId: id } }),
            prisma.promoPlanTarget.createMany({ data: draft.planKeys.map((planKey) => ({ campaignId: id, planKey })) }),
            prisma.promoBatchTarget.createMany({ data: draft.batchIds.map((batchId) => ({ campaignId: id, batchId })) }),
            prisma.promoCustomerTarget.createMany({ data: draft.userIds.map((userId) => ({ campaignId: id, userId })) }),
        ]);

        const changed = changedFields(before as Record<string, unknown>, draft.data as Record<string, unknown>);
        await audit({
            action: 'promo.update',
            entity: 'PromoCampaign',
            entityId: id,
            // Only the fields that moved, each with the value it left from, so the
            // log reads as a diff rather than two full snapshots.
            before: Object.fromEntries(
                Object.entries(changed).map(([k, v]) => [k, v?.from]),
            ),
            after: {
                ...Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v?.to])),
                planKeys: draft.planKeys,
                batchIds: draft.batchIds,
                customerCount: draft.userIds.length,
            },
        });

        return NextResponse.json({ campaign: await toCampaignView(updated) });
    } catch (error) {
        if (error instanceof Response && error.status === 409) {
            return NextResponse.json({ error: 'That code is already taken by another campaign.' }, { status: 409 });
        }
        return handleValidationError(error);
    }
}

/** Status moves + the hold sweep, each guarded on the state it expects to leave. */
async function applyAction(
    id: string,
    action: string,
    body: Record<string, unknown>,
    audit: ReturnType<typeof auditAs>,
) {
    if (action === 'sweep') {
        const released = await sweepExpiredPromoHolds();
        await audit({ action: 'promo.sweep_holds', entity: 'PromoCampaign', entityId: id, after: { released } });
        return NextResponse.json({ ok: true, released });
    }

    const to = ({ activate: 'ACTIVE', resume: 'ACTIVE', pause: 'PAUSED', archive: 'ARCHIVED', draft: 'DRAFT' } as const)[
        action as 'activate' | 'resume' | 'pause' | 'archive' | 'draft'
    ];
    if (!to) return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    if (!PROMO_SETTABLE_STATUSES.includes(to)) {
        return NextResponse.json({ error: 'That status cannot be set by hand.' }, { status: 400 });
    }

    // Archiving is one-way for the discount itself: the campaign must never be
    // re-activated with the same code after customers were charged under it, so
    // reviving an ARCHIVED row is a deliberate second action (`activate`) rather
    // than an accident of clicking the wrong menu item.
    const guard: Prisma.PromoCampaignWhereInput = to === 'ACTIVE'
        ? { id, status: { not: 'ARCHIVED' } }
        : { id, status: { not: to } };

    const moved = await prisma.promoCampaign.updateMany({ where: guard, data: { status: to } });
    if (moved.count === 0) {
        const current = await prisma.promoCampaign.findUnique({ where: { id }, select: { status: true } });
        if (!current) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });
        return NextResponse.json({
            error: to === 'ACTIVE'
                ? 'An archived campaign cannot be reactivated — duplicate it instead, so the archive stays a true record.'
                : `Campaign is already ${current.status}.`,
        }, { status: 400 });
    }

    await audit({
        action: `promo.${action}`,
        entity: 'PromoCampaign',
        entityId: id,
        after: { status: to, reason: typeof body.reason === 'string' ? body.reason.slice(0, 200) : null },
    });
    const fresh = await prisma.promoCampaign.findUniqueOrThrow({ where: { id }, include: CAMPAIGN_INCLUDE });
    return NextResponse.json({ ok: true, campaign: await toCampaignView(fresh) });
}

/**
 * DELETE is only for a campaign that never went out: a DRAFT or a code nobody ever
 * redeemed. Anything with redemption history must be ARCHIVED instead, because those
 * rows are the audit trail for money the business already took — and requirement
 * "preserve existing payment records" is exactly about not letting a tidy-up click
 * delete financial history.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const admin = await requireAdmin();
    if (!admin) return forbidden();
    const audit = auditAs(admin, request);

    try {
        const { id } = await params;
        const existing = await prisma.promoCampaign.findUnique({
            where: { id },
            select: {
                id: true, code: true, campaignName: true, status: true,
                _count: { select: { redemptions: true, reservations: true } },
            },
        });
        if (!existing) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });

        if (existing._count.redemptions > 0) {
            return NextResponse.json({
                error: `${existing.code} has ${existing._count.redemptions} redemption(s) on record. Archive it instead — the history has to stay.`,
            }, { status: 409 });
        }

        const snapshot = await prisma.promoCampaign.findUniqueOrThrow({ where: { id } });
        await prisma.promoCampaign.delete({ where: { id } }); // cascades: targets + holds
        await audit({ action: 'promo.delete', entity: 'PromoCampaign', entityId: id, before: snapshot });
        return NextResponse.json({ ok: true });
    } catch (error) {
        return handleValidationError(error);
    }
}
