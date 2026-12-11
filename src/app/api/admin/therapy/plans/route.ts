import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireDepartment } from '@/lib/admin-auth';
import { recordAudit } from '@/lib/audit';
import { readJson, str, optStr, handleValidationError } from '@/lib/validation';
import { generatePlanSessions, parseDaysOfWeek, daysOfWeekToString, isValidTime, GENERATE_AHEAD_DAYS, DEFAULT_SESSION_MINUTES } from '@/lib/therapy';
import { notifyTherapistAssigned, notifyScheduleAllocated } from '@/lib/therapy-notify';
import { Role } from '@/generated/prisma/client';
import type { SessionPayload } from '@/lib/jwt';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

/** The team that owns 1:1 therapy allocation. */
async function requireTherapyAdmin(): Promise<SessionPayload | null> {
    return requireDepartment('THERAPIST');
}

/** Any admin can read the lists; only the therapy team can mutate. */
async function requireAnyAdmin(): Promise<SessionPayload | null> {
    return requireDepartment(['THERAPIST', 'CONTENT', 'SUPPORT', 'TRAINER']);
}

/** GET — plan list (optionally filtered by status or member). */
export async function GET(request: Request) {
    const admin = await requireAnyAdmin();
    if (!admin) return forbidden();
    try {
        const url = new URL(request.url);
        const status = url.searchParams.get('status');
        const userId = url.searchParams.get('userId');
        const plans = await prisma.therapyPlan.findMany({
            where: {
                ...(status ? { status: status as 'AWAITING_ASSIGNMENT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED' } : {}),
                ...(userId ? { userId } : {}),
            },
            orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
            take: 200,
            include: {
                user: { select: { id: true, name: true, email: true, timezone: true } },
                therapist: { select: { id: true, name: true, email: true } },
                sessions: {
                    where: { date: { gte: new Date() }, status: { in: ['PENDING', 'CONFIRMED'] } },
                    orderBy: { date: 'asc' },
                    take: 4,
                    select: { id: true, date: true, durationMinutes: true, status: true },
                },
            },
        });
        const awaiting = await prisma.therapyPlan.count({ where: { status: 'AWAITING_ASSIGNMENT' } });
        const teachers = await prisma.user.findMany({
            where: { role: { in: [Role.TEACHER, Role.SUPER_ADMIN] }, active: true },
            select: { id: true, name: true }, orderBy: { name: 'asc' },
        });
        return NextResponse.json({ plans, awaiting, teachers });
    } catch (error) {
        console.error('Admin therapy plans GET error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/**
 * POST — create a plan (enrol a member) and optionally allocate it in the same
 * call. Body: { userId, therapistId?, daysOfWeek?, startTime?, startDate?,
 * endDate?, sessionsPerWeek?, durationMinutes?, notes? }.
 * With therapist + schedule the plan goes ACTIVE and its first 4 weeks of
 * sessions are generated; otherwise it stays AWAITING_ASSIGNMENT.
 */
export async function POST(request: Request) {
    const admin = await requireTherapyAdmin();
    if (!admin) return forbidden();
    try {
        const body = await readJson(request);
        const userId = str(body.userId, { label: 'member', min: 1, max: 64 });

        const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true, timezone: true } });
        if (!user) return NextResponse.json({ error: 'Member not found.' }, { status: 404 });

        const existing = await prisma.therapyPlan.findFirst({
            where: { userId, status: { in: ['AWAITING_ASSIGNMENT', 'ACTIVE', 'PAUSED'] } },
        });
        if (existing) {
            return NextResponse.json({ error: 'This member already has an active therapy plan.' }, { status: 409 });
        }

        // Allocation fields (all optional at creation)
        const therapistId = optStr(body.therapistId, { label: 'therapist', min: 1, max: 64 }) || null;
        let therapist = null;
        if (therapistId) {
            therapist = await prisma.user.findFirst({
                where: { id: therapistId, active: true, role: { in: [Role.TEACHER, Role.SUPER_ADMIN] } },
                select: { id: true, name: true },
            });
            if (!therapist) return NextResponse.json({ error: 'Therapist not found.' }, { status: 400 });
        }
        const startTime = optStr(body.startTime, { label: 'startTime', min: 1, max: 5 }) || null;
        if (startTime && !isValidTime(startTime)) return NextResponse.json({ error: 'startTime must be HH:MM (24h, IST).' }, { status: 400 });
        const daysRaw = optStr(body.daysOfWeek, { label: 'daysOfWeek', min: 1, max: 64 });
        const days = daysRaw ? parseDaysOfWeek(daysRaw) : [];
        if (therapistId && days.length === 0) return NextResponse.json({ error: 'Pick at least one day of the week.' }, { status: 400 });
        const sessionsPerWeekRaw = optStr(body.sessionsPerWeek, { label: 'sessionsPerWeek', min: 1, max: 3 });
        const sessionsPerWeek = sessionsPerWeekRaw ? Math.max(1, Math.min(14, parseInt(sessionsPerWeekRaw, 10) || 1)) : days.length || 1;
        const durationRaw = optStr(body.durationMinutes, { label: 'durationMinutes', min: 1, max: 4 });
        const durationMinutes = durationRaw ? Math.max(15, Math.min(180, parseInt(durationRaw, 10) || DEFAULT_SESSION_MINUTES)) : DEFAULT_SESSION_MINUTES;
        const startDateRaw = optStr(body.startDate, { label: 'startDate', min: 1, max: 40 });
        const startDate = startDateRaw ? new Date(`${startDateRaw}T00:00:00+05:30`) : new Date();
        if (Number.isNaN(startDate.getTime())) return NextResponse.json({ error: 'startDate is not a valid date.' }, { status: 400 });
        if (therapistId && !startTime) return NextResponse.json({ error: 'Pick a session start time.' }, { status: 400 });
        const endDateRaw = optStr(body.endDate, { label: 'endDate', min: 1, max: 40 });
        const endDate = endDateRaw ? new Date(`${endDateRaw}T23:59:59+05:30`) : null;
        if (endDate && (!Number.isFinite(+endDate) || endDate < startDate)) return NextResponse.json({ error: 'Pick an end date on or after the start date.' }, { status: 400 });
        const notes = optStr(body.notes, { label: 'notes', max: 2000 }) || null;

        const plan = await prisma.therapyPlan.create({
            data: {
                userId,
                therapistId,
                status: therapistId ? 'ACTIVE' : 'AWAITING_ASSIGNMENT',
                sessionsPerWeek,
                durationMinutes,
                daysOfWeek: daysOfWeekToString(days),
                startTime,
                startDate,
                endDate,
                assignedById: therapistId ? admin.id : null,
                assignedAt: therapistId ? new Date() : null,
                notes,
            },
        });

        await recordAudit({
            actorId: admin.id, actorEmail: admin.email, action: 'therapy.plan.create', entity: 'TherapyPlan', entityId: plan.id,
            after: { userId: plan.userId, therapistId, status: plan.status },
            ip: request.headers.get('cf-connecting-ip'),
        });

        let generated = 0;
        if (therapistId && therapist && days.length > 0 && startTime) {
            generated = await generatePlanSessions(plan.id, new Date(Math.max(+startDate, Date.now())), new Date(Date.now() + GENERATE_AHEAD_DAYS * 86_400_000));
            await notifyTherapistAssigned(plan.userId, therapist.name);
            const first = await prisma.booking.findFirst({ where: { planId: plan.id, date: { gte: new Date() } }, orderBy: { date: 'asc' }, select: { date: true } });
            if (first) await notifyScheduleAllocated(plan.userId, first.date, user.timezone);
        }
        return NextResponse.json({ plan, generated }, { status: 201 });
    } catch (error) {
        return handleValidationError(error);
    }
}
