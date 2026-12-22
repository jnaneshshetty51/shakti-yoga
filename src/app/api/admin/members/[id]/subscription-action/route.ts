import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin-auth';
import { SubscriptionStatus, PlanType, Role, Prisma, type Subscription } from '@/generated/prisma/client';

/**
 * RESUME/EXTEND read renewalDate then write it back — a lost-update race when two
 * admins act on the same subscription at once. D1 has no transaction isolation, so
 * each write only applies if renewalDate/pausedAt are still what was read; on a
 * clash it re-reads once, then gives up with SubscriptionConflict (409).
 */
class SubscriptionConflict extends Error {}

async function updateIfUnchanged(
    id: string,
    next: (fresh: Subscription) => Prisma.SubscriptionUpdateManyMutationInput,
) {
    for (let attempt = 0; attempt < 2; attempt++) {
        const fresh = await prisma.subscription.findUniqueOrThrow({ where: { id } });
        const data = next(fresh);
        const { count } = await prisma.subscription.updateMany({
            where: { id, renewalDate: fresh.renewalDate, pausedAt: fresh.pausedAt },
            data,
        });
        if (count === 1) return { fresh, updated: await prisma.subscription.findUniqueOrThrow({ where: { id } }) };
    }
    throw new SubscriptionConflict();
}

const conflict = () =>
    NextResponse.json({ error: 'This subscription was just changed by someone else. Reload and try again.' }, { status: 409 });

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
    const admin = await requireAdmin();
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { id } = await ctx.params;

    const body = await req.json().catch(() => null);
    if (!body || !body.action) {
        return NextResponse.json({ error: 'Action is required' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
        where: { id },
        include: { subscription: true },
    });
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    const sub = user.subscription;
    if (!sub && body.action !== 'CREATE') {
        return NextResponse.json({ error: 'User does not have an active subscription' }, { status: 400 });
    }

    const { action, days, reason, targetPlanType, targetPlanKey } = body;

    if (action === 'PAUSE') {
        const pauseDate = new Date();
        const updated = await prisma.subscription.update({
            where: { id: sub!.id },
            data: {
                pausedAt: pauseDate,
                status: SubscriptionStatus.PAUSED,
            },
        });

        await prisma.auditLog.create({
            data: {
                actorId: admin.id,
                actorEmail: admin.email,
                action: 'subscription.pause',
                entity: 'Subscription',
                entityId: sub!.id,
                before: { status: sub!.status, pausedAt: sub!.pausedAt },
                after: { status: 'PAUSED', pausedAt: pauseDate.toISOString(), reason: reason || 'Member freeze' },
            },
        });

        return NextResponse.json({ success: true, subscription: updated });
    }

    if (action === 'RESUME') {
        let res;
        try {
            res = await updateIfUnchanged(sub!.id, (fresh) => {
                const newRenewal = new Date(fresh.renewalDate);
                if (fresh.pausedAt) {
                    const pausedDurationMs = Date.now() - new Date(fresh.pausedAt).getTime();
                    const pausedDays = Math.max(1, Math.round(pausedDurationMs / (1000 * 60 * 60 * 24)));
                    newRenewal.setDate(newRenewal.getDate() + pausedDays);
                }
                return { pausedAt: null, status: SubscriptionStatus.ACTIVE, renewalDate: newRenewal };
            });
        } catch (e) {
            if (e instanceof SubscriptionConflict) return conflict();
            throw e;
        }
        const { fresh, updated } = res;

        await prisma.auditLog.create({
            data: {
                actorId: admin.id,
                actorEmail: admin.email,
                action: 'subscription.resume',
                entity: 'Subscription',
                entityId: fresh.id,
                before: { status: fresh.status, renewalDate: fresh.renewalDate },
                after: { status: 'ACTIVE', renewalDate: updated.renewalDate.toISOString(), reason: reason || 'Member unfreeze' },
            },
        });

        return NextResponse.json({ success: true, subscription: updated });
    }

    if (action === 'EXTEND') {
        const addDays = Number(days);
        if (!addDays || addDays <= 0) {
            return NextResponse.json({ error: 'Valid number of extension days required' }, { status: 400 });
        }

        let res;
        try {
            res = await updateIfUnchanged(sub!.id, (fresh) => {
                const newRenewal = new Date(fresh.renewalDate);
                newRenewal.setDate(newRenewal.getDate() + addDays);
                return { renewalDate: newRenewal, status: SubscriptionStatus.ACTIVE };
            });
        } catch (e) {
            if (e instanceof SubscriptionConflict) return conflict();
            throw e;
        }
        const { fresh, updated } = res;

        await prisma.auditLog.create({
            data: {
                actorId: admin.id,
                actorEmail: admin.email,
                action: 'subscription.extend',
                entity: 'Subscription',
                entityId: fresh.id,
                before: { renewalDate: fresh.renewalDate.toISOString() },
                after: { renewalDate: updated.renewalDate.toISOString(), addedDays: addDays, reason: reason || 'Validity grant' },
            },
        });

        return NextResponse.json({ success: true, subscription: updated });
    }

    if (action === 'SWITCH_TRACK') {
        if (!targetPlanType || !(targetPlanType in PlanType)) {
            return NextResponse.json({ error: 'Valid target PlanType is required' }, { status: 400 });
        }

        const isTherapy = targetPlanType === PlanType.YOGA_THERAPY;
        const newRole = isTherapy ? Role.MEMBER_THERAPY : Role.MEMBER_EVERYDAY;

        // planType and role must move together — a Promise.all here can leave the member
        // split-brained (right plan, wrong role or vice versa) if one write fails.
        const [updatedSub] = await prisma.$transaction([
            prisma.subscription.update({
                where: { id: sub!.id },
                data: {
                    planType: targetPlanType as PlanType,
                    planKey: targetPlanKey || (isTherapy ? 'therapy_monthly' : 'everyday_monthly'),
                },
            }),
            prisma.user.update({
                where: { id },
                data: { role: newRole },
            }),
        ]);

        await prisma.auditLog.create({
            data: {
                actorId: admin.id,
                actorEmail: admin.email,
                action: 'subscription.track_switch',
                entity: 'Subscription',
                entityId: sub!.id,
                before: { planType: sub!.planType, planKey: sub!.planKey, role: user.role },
                after: { planType: targetPlanType, planKey: targetPlanKey, role: newRole, reason },
            },
        });

        return NextResponse.json({ success: true, subscription: updatedSub });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
