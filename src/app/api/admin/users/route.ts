import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin, requireSuperAdmin, assertUserDeletable } from '@/lib/admin-auth';
import { recordAudit } from '@/lib/audit';
import { getClientIp } from '@/lib/rate-limit';
import { Role, Prisma } from '@/generated/prisma/client';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

// role/status columns as exposed to the client (lowercase role, derived
// Active/Trial/Inactive status) don't exist as literal DB columns — map
// back to the real query shape they're standing in for.
const ROLE_FILTER: Record<string, Role> = {
    member_everyday: 'MEMBER_EVERYDAY',
    member_therapy: 'MEMBER_THERAPY',
    trial: 'TRIAL',
    TEACHER: 'TEACHER',
    SUPER_ADMIN: 'SUPER_ADMIN',
};

export async function GET(request: Request) {
    try {
        const payload = await requireAdmin();
        if (!payload) return forbidden();

        const url = new URL(request.url);
        const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
        const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(url.searchParams.get('pageSize')) || DEFAULT_PAGE_SIZE));
        const q = url.searchParams.get('q')?.trim();
        const statusFilter = url.searchParams.get('status'); // 'Active' | 'Trial' | 'Inactive'
        const roleFilter = url.searchParams.get('role');
        const sortKey = url.searchParams.get('sortKey');
        const sortDir: Prisma.SortOrder = url.searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc';

        const where: Prisma.UserWhereInput = {
            ...(q ? { OR: [{ name: { contains: q } }, { email: { contains: q } }] } : {}),
            ...(roleFilter && ROLE_FILTER[roleFilter] ? { role: ROLE_FILTER[roleFilter] } : {}),
            ...(statusFilter === 'Active' ? { subscription: { status: 'ACTIVE' } }
                : statusFilter === 'Trial' ? { OR: [{ subscription: { status: 'TRIAL' } }, { role: 'TRIAL', subscription: null }] }
                    : statusFilter === 'Inactive' ? { AND: [{ subscription: { is: null } }, { role: { not: 'TRIAL' } }] }
                        : {}),
        };

        // Only "name"/"email"/"joinedAt" map to a real, directly-sortable
        // column — status/role/lastLogin are derived/formatted for display
        // (see the map below), so a raw orderBy on them wouldn't mean what
        // the column header implies. Fall back to createdAt desc otherwise.
        const orderBy: Prisma.UserOrderByWithRelationInput =
            sortKey === 'name' ? { name: sortDir }
                : sortKey === 'email' ? { email: sortDir }
                    : sortKey === 'joinedAt' ? { createdAt: sortDir }
                        : { createdAt: 'desc' };

        const [users, totalCount] = await Promise.all([
            prisma.user.findMany({
                where,
                include: { subscription: true },
                orderBy,
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            prisma.user.count({ where }),
        ]);

        const formattedUsers = users.map(user => {
            const subscription = user.subscription;
            let status: 'Active' | 'Inactive' | 'Trial' = 'Inactive';

            if (subscription) {
                if (subscription.status === 'ACTIVE') {
                    status = 'Active';
                } else if (subscription.status === 'TRIAL') {
                    status = 'Trial';
                }
            } else if (user.role === 'TRIAL') {
                status = 'Trial';
            }

            return {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role.toLowerCase(),
                credits: user.credits,
                active: user.active,
                phone: user.phone,
                country: user.country,
                status,
                plan: subscription ?
                    subscription.planType === 'EVERYDAY_YOGA' ? 'Everyday Yoga' :
                        subscription.planType === 'YOGA_THERAPY' ? 'Yoga Therapy' : 'Trial' : undefined,
                lastLogin: user.lastLogin ? formatRelativeTime(user.lastLogin) : 'Never',
                joinedAt: formatDate(user.createdAt),
            };
        });

        return NextResponse.json({ users: formattedUsers, page, pageSize, totalCount });
    } catch (error) {
        console.error('Admin users API error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PATCH(request: Request) {
    const admin = await requireAdmin();
    if (!admin) return forbidden();

    try {
        const body = await request.json().catch(() => ({}));
        const { id, name, role, credits, phone, country, active } = body;
        if (!id) return NextResponse.json({ error: 'Missing user id' }, { status: 400 });
        if (active === false && id === admin.id) {
            return NextResponse.json({ error: 'You cannot deactivate your own account.' }, { status: 400 });
        }

        if (role && !(role in Role)) {
            return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
        }

        const before = await prisma.user.findUnique({
            where: { id },
            select: { name: true, role: true, credits: true, phone: true, country: true, active: true },
        });
        if (!before) return NextResponse.json({ error: 'User not found' }, { status: 404 });

        // Granting OR removing an admin tier is a super-admin-only action.
        const ADMIN_ROLES = ['SUPER_ADMIN', 'STAFF_ADMIN'];
        const touchesAdmin =
            role !== undefined && (ADMIN_ROLES.includes(role) || ADMIN_ROLES.includes(before.role));
        if (touchesAdmin && !(await requireSuperAdmin())) {
            return NextResponse.json(
                { error: 'Only a super admin can change admin roles.' },
                { status: 403 },
            );
        }

        const data: Record<string, unknown> = {};
        if (name !== undefined) data.name = String(name).trim();
        if (role !== undefined) data.role = role as Role;
        if (credits !== undefined) data.credits = Math.max(0, Math.trunc(Number(credits) || 0));
        if (phone !== undefined) data.phone = phone || null;
        if (country !== undefined) data.country = country || null;
        if (active !== undefined) {
            data.active = Boolean(active);
            // Revoke live sessions when deactivating.
            if (!active) data.tokenVersion = { increment: 1 };
        }

        const user = await prisma.user.update({ where: { id }, data });

        await recordAudit({
            actorId: admin.id, actorEmail: admin.email, ip: getClientIp(request),
            action: active === false ? 'user.deactivate' : active === true ? 'user.reactivate' : 'user.update',
            entity: 'User', entityId: id,
            before, after: { name: user.name, role: user.role, credits: user.credits, phone: user.phone, country: user.country, active: user.active },
        });

        return NextResponse.json({ user: { id: user.id, name: user.name, role: user.role } });
    } catch (error) {
        console.error('Admin users PATCH error:', error);
        return NextResponse.json({ error: 'Could not update user' }, { status: 500 });
    }
}

export async function DELETE(request: Request) {
    const admin = await requireAdmin();
    if (!admin) return forbidden();

    try {
        const id = new URL(request.url).searchParams.get('id');
        if (!id) return NextResponse.json({ error: 'Missing user id' }, { status: 400 });

        const target = await prisma.user.findUnique({
            where: { id }, select: { email: true, name: true, role: true },
        });
        if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 });

        const denyReason = await assertUserDeletable(admin, { id, role: target.role });
        if (denyReason) return NextResponse.json({ error: denyReason }, { status: 409 });

        // Clear dependent rows that have no cascade, then delete. A teacher's
        // availability rules have no cascade either — assertUserDeletable
        // already confirmed they have no live class batches or upcoming
        // sessions, so this is safe to clear alongside everything else.
        await prisma.$transaction([
            prisma.subscription.deleteMany({ where: { userId: id } }),
            prisma.payment.deleteMany({ where: { userId: id } }),
            prisma.booking.deleteMany({ where: { OR: [{ userId: id }, { teacherId: id }] } }),
            prisma.classAttendance.deleteMany({ where: { userId: id } }),
            prisma.story.deleteMany({ where: { userId: id } }),
            prisma.teacherAvailability.deleteMany({ where: { teacherId: id } }),
            prisma.user.delete({ where: { id } }),
        ]);

        await recordAudit({
            actorId: admin.id, actorEmail: admin.email, ip: getClientIp(request),
            action: 'user.delete', entity: 'User', entityId: id, before: target,
        });
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Admin users DELETE error:', error);
        // Prisma P2003 = foreign key constraint violation — some other
        // relation still references this user. Surface a clearer message
        // than the generic fallback rather than a bare 500.
        const isFkViolation = typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2003';
        return NextResponse.json(
            { error: isFkViolation ? 'This user still has related records elsewhere that need to be reassigned or removed first.' : 'Could not delete user' },
            { status: isFkViolation ? 409 : 500 },
        );
    }
}

function formatRelativeTime(date: Date): string {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins} ${diffMins === 1 ? 'minute' : 'minutes'} ago`;
    if (diffHours < 24) return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;
    if (diffDays < 7) return `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`;
    return formatDate(date);
}

function formatDate(date: Date): string {
    return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    }).format(date);
}

