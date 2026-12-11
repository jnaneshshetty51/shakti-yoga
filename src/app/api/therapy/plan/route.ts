import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { syncSubscriptionState } from '@/lib/subscription';
import { rateLimit, getClientIp } from '@/lib/rate-limit';
import { recordAudit } from '@/lib/audit';
import { handleValidationError, ValidationError, readJson, optStr } from '@/lib/validation';
import { formatSessionDateTime, zoneLabel } from '@/lib/timezone';

/**
 * Member-facing 1:1 Therapy Plan API. Members never pick slots — they either
 * see their allocated therapist + upcoming sessions, or the
 * "Awaiting Therapist and Schedule Assignment" state.
 *
 * GET    /api/therapy/plan            — my plan + upcoming/past sessions (member-local times)
 * POST   /api/therapy/plan            — enrol (self-service intake-approved member) → AWAITING_ASSIGNMENT
 * DELETE /api/therapy/plan            — withdraw a plan that hasn't been allocated yet
 */

function serializeSessions(rows: { id: string; date: Date; durationMinutes: number | null; status: string; notes: string | null; meetingLink: string | null }[], tz: string | null | undefined) {
    return rows.filter(b => +b.date + ((b.durationMinutes ?? 45) + 15) * 60_000 >= Date.now()).map((b) => ({
        id: b.id,
        date: b.date.toISOString(),
        localDate: formatSessionDateTime(b.date, tz),
        durationMinutes: b.durationMinutes ?? 45,
        status: b.status,
        hasMeetingLink: Boolean(b.meetingLink),
        notes: b.notes,
    }));
}

export async function GET() {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const user = await prisma.user.findUnique({ where: { id: session.id }, select: { id: true, name: true, timezone: true } });
        if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

        const plan = await prisma.therapyPlan.findFirst({
            where: { userId: user.id, status: { in: ['AWAITING_ASSIGNMENT', 'ACTIVE', 'PAUSED'] } },
            include: {
                therapist: { select: { id: true, name: true } },
            },
        });

        const bookings = await prisma.booking.findMany({
            where: {
                userId: user.id, type: 'THERAPY_SESSION',
                OR: plan ? [{ planId: plan.id }, { planId: null }] : [{ planId: null }],
                status: { in: ['PENDING', 'CONFIRMED'] },
                date: { gte: new Date(Date.now() - 195 * 60_000) },
            },
            orderBy: { date: 'asc' }, take: 16,
            select: { id: true, date: true, durationMinutes: true, status: true, notes: true, meetingLink: true },
        });
        const sessions = serializeSessions(bookings, user.timezone).slice(0, 12);
        if (!plan) {
            return NextResponse.json({
                plan: null,
                state: sessions.length > 0 ? 'LEGACY_SESSIONS' : 'NONE',
                sessions,
                timezone: zoneLabel(user.timezone),
            });
        }

        return NextResponse.json({
            plan: {
                id: plan.id,
                status: plan.status,
                therapist: plan.therapist ? { id: plan.therapist.id, name: plan.therapist.name } : null,
                sessionsPerWeek: plan.sessionsPerWeek,
                durationMinutes: plan.durationMinutes,
                daysOfWeek: plan.daysOfWeek,
                startTime: plan.startTime,
                startDate: plan.startDate?.toISOString() ?? null,
                endDate: plan.endDate?.toISOString() ?? null,
                pausedUntil: plan.pausedUntil?.toISOString() ?? null,
                assignedAt: plan.assignedAt?.toISOString() ?? null,
            },
            state: plan.status,
            awaitingAssignment: plan.status === 'AWAITING_ASSIGNMENT',
            sessions,
            timezone: zoneLabel(user.timezone),
        });
    } catch (error) {
        console.error('Therapy plan GET error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/** POST — enrol the member: creates an AWAITING_ASSIGNMENT plan (the Shakti team allocates from there). */
export async function POST(request: Request) {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const limit = await rateLimit(`therapy-enrol:${session.id}`, 5, 3_600_000);
        if (!limit.allowed) return NextResponse.json({ error: 'Too many enrolment attempts.' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } });
        const user = await prisma.user.findUnique({ where: { id: session.id }, select: { id: true, role: true } });
        if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
        if (await syncSubscriptionState(user.id, user.role) !== 'MEMBER_THERAPY') {
            return NextResponse.json({ error: 'An active Yoga Therapy membership is required.', paywall: true }, { status: 403 });
        }
        const existing = await prisma.therapyPlan.findFirst({
            where: { userId: user.id, status: { in: ['AWAITING_ASSIGNMENT', 'ACTIVE', 'PAUSED'] } },
        });
        if (existing) return NextResponse.json({ error: 'You already have a therapy plan in progress.' }, { status: 409 });

        let body: Record<string, unknown> = {};
        try { body = await readJson(request); } catch { /* note is optional */ }
        const note = optStr(body?.note, { label: 'note', max: 500 }) || null;
        const plan = await prisma.therapyPlan.create({
            data: { userId: user.id, status: 'AWAITING_ASSIGNMENT', notes: note },
        });
        await recordAudit({
            actorId: session.id, actorEmail: session.email, action: 'therapy.plan.enrol', entity: 'TherapyPlan', entityId: plan.id,
            after: { userId: user.id, status: 'AWAITING_ASSIGNMENT' }, ip: getClientIp(request),
        });
        return NextResponse.json({ plan: { id: plan.id, status: plan.status }, awaitingAssignment: true }, { status: 201 });
    } catch (error) {
        if (error instanceof ValidationError) return handleValidationError(error);
        console.error('Therapy plan POST error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/** DELETE — withdraw an unallocated plan (member changed their mind before the team assigned anyone). */
export async function DELETE() {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const plan = await prisma.therapyPlan.findFirst({
            where: { userId: session.id, status: 'AWAITING_ASSIGNMENT' },
        });
        if (!plan) return NextResponse.json({ error: 'No pending therapy plan to withdraw.' }, { status: 404 });
        const withdrawn = await prisma.therapyPlan.updateMany({ where: { id: plan.id, status: 'AWAITING_ASSIGNMENT' }, data: { status: 'CANCELLED' } });
        if (!withdrawn.count) return NextResponse.json({ error: 'Your plan has already been allocated.' }, { status: 409 });
        await recordAudit({
            actorId: session.id, actorEmail: session.email, action: 'therapy.plan.withdraw', entity: 'TherapyPlan', entityId: plan.id,
            before: { status: 'AWAITING_ASSIGNMENT' }, after: { status: 'CANCELLED' },
        });
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Therapy plan DELETE error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
