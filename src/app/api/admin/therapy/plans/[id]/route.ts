import { NextResponse } from 'next/server';
import { getDb, prisma } from '@/lib/prisma';
import { requireDepartment } from '@/lib/admin-auth';
import { recordAudit } from '@/lib/audit';
import { readJson, str, optStr, handleValidationError } from '@/lib/validation';
import { generatePlanSessions, parseDaysOfWeek, daysOfWeekToString, isValidTime, findSessionConflicts, GENERATE_AHEAD_DAYS, DEFAULT_SESSION_MINUTES } from '@/lib/therapy';
import { notifyTherapistAssigned, notifyScheduleAllocated, notifyPlanPaused, notifyPlanResumed, notifyPlanCompleted, notifySessionRescheduled, notifySessionCancelled } from '@/lib/therapy-notify';
import { Role } from '@/generated/prisma/client';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

const requireTherapyAdmin = () => requireDepartment('THERAPIST');

async function loadPlan(id: string) {
    return prisma.therapyPlan.findUnique({
        where: { id },
        include: {
            user: { select: { id: true, name: true, email: true, timezone: true } },
            therapist: { select: { id: true, name: true } },
        },
    });
}

/** GET — one plan with its upcoming + past sessions. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
    const admin = await requireDepartment(['THERAPIST', 'CONTENT', 'SUPPORT', 'TRAINER']);
    if (!admin) return forbidden();
    const { id } = await ctx.params;
    const plan = await prisma.therapyPlan.findUnique({
        where: { id },
        include: {
            user: { select: { id: true, name: true, email: true, timezone: true } },
            therapist: { select: { id: true, name: true, email: true } },
            sessions: { orderBy: { date: 'desc' }, take: 60, select: { id: true, date: true, durationMinutes: true, status: true, notes: true, meetingLink: true } },
        },
    });
    if (!plan) return NextResponse.json({ error: 'Plan not found.' }, { status: 404 });
    return NextResponse.json({ plan });
}

/**
 * PATCH — mutate a plan. Body is one action at a time:
 *  { action: 'allocate',   therapistId, daysOfWeek, startTime, startDate?, endDate?, durationMinutes?, sessionsPerWeek? }
 *  { action: 'reassign',   therapistId }
 *  { action: 'reschedule', daysOfWeek, startTime, durationMinutes?, fromDate? }  — future sessions regenerated
 *  { action: 'pause' }     — hold future sessions
 *  { action: 'resume' }    — regenerate the held sessions
 *  { action: 'complete' } / { action: 'cancel' }
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
    const admin = await requireTherapyAdmin();
    if (!admin) return forbidden();
    const { id } = await ctx.params;
    try {
        const body = await readJson(request);
        const action = str(body.action, { label: 'action', min: 1, max: 20 });
        const plan = await loadPlan(id);
        if (!plan) return NextResponse.json({ error: 'Plan not found.' }, { status: 404 });

        switch (action) {
            case 'allocate': {
                if (plan.status === 'COMPLETED' || plan.status === 'CANCELLED') {
                    return NextResponse.json({ error: `Plan is already ${plan.status.toLowerCase()}.` }, { status: 409 });
                }
                const therapistId = str(body.therapistId, { label: 'therapist', min: 1, max: 64 });
                const therapist = await prisma.user.findFirst({
                    where: { id: therapistId, active: true, role: { in: [Role.TEACHER, Role.SUPER_ADMIN] } },
                    select: { id: true, name: true },
                });
                if (!therapist) return NextResponse.json({ error: 'Therapist not found.' }, { status: 400 });
                const daysRaw = str(body.daysOfWeek, { label: 'daysOfWeek', min: 1, max: 64 });
                const days = parseDaysOfWeek(daysRaw);
                if (days.length === 0) return NextResponse.json({ error: 'Pick at least one day of the week.' }, { status: 400 });
                const startTime = str(body.startTime, { label: 'startTime', min: 1, max: 5 });
                if (!isValidTime(startTime)) return NextResponse.json({ error: 'startTime must be HH:MM (24h, IST).' }, { status: 400 });
                const durationRaw = optStr(body.durationMinutes, { label: 'durationMinutes', min: 1, max: 4 });
                const durationMinutes = durationRaw ? Math.max(15, Math.min(180, parseInt(durationRaw, 10) || DEFAULT_SESSION_MINUTES)) : plan.durationMinutes || DEFAULT_SESSION_MINUTES;
                const startDateRaw = optStr(body.startDate, { label: 'startDate', min: 1, max: 40 });
                const startDate = startDateRaw ? new Date(`${startDateRaw}T00:00:00+05:30`) : new Date();
                const endDateRaw = optStr(body.endDate, { label: 'endDate', min: 1, max: 40 });
                const endDate = endDateRaw ? new Date(`${endDateRaw}T23:59:59+05:30`) : plan.endDate;

                if (plan.status === 'PAUSED') return NextResponse.json({ error: 'Resume the plan before editing its schedule.' }, { status: 409 });
                if (!Number.isFinite(+startDate) || (endDate && (!Number.isFinite(+endDate) || endDate < startDate))) {
                    return NextResponse.json({ error: 'Pick a valid plan date range.' }, { status: 400 });
                }
                const at = new Date().toISOString().replace('Z', '+00:00');
                const dayCsv = daysOfWeekToString(days);
                const db = getDb();
                const revision = plan.updatedAt.toISOString();
                const result = await db.batch([
                    db.prepare(`UPDATE TherapyPlan SET therapistId=?,status='ACTIVE',sessionsPerWeek=?,daysOfWeek=?,startTime=?,
                        durationMinutes=?,startDate=?,endDate=?,pausedAt=NULL,pausedUntil=NULL,assignedById=?,assignedAt=?,updatedAt=?
                        WHERE id=? AND julianday(updatedAt)=julianday(?)`)
                        .bind(therapistId, days.length, dayCsv, startTime, durationMinutes, startDate.toISOString(), endDate?.toISOString() ?? null, admin.id, at, at, id, revision),
                    // Keep history and one-off moves. Replace future regular slots that no longer fit.
                    db.prepare(`DELETE FROM Booking WHERE planId=? AND date>=? AND occurrenceDate=date
                        AND status IN ('CONFIRMED','PENDING') AND remindedAt IS NULL
                        AND (CAST(strftime('%w',date,'+330 minutes') AS INTEGER) NOT IN (${days.map(() => '?').join(',')})
                            OR strftime('%H:%M',date,'+330 minutes')<>? OR julianday(date)<julianday(?) OR julianday(date)>julianday(?))
                        AND EXISTS(SELECT 1 FROM TherapyPlan WHERE id=? AND updatedAt=?)`)
                        .bind(id, at, ...days, startTime, startDate.toISOString(), endDate?.toISOString() ?? '9999-12-31', id, at),
                    db.prepare(`UPDATE Booking SET meetingLink=CASE WHEN teacherId<>? THEN NULL ELSE meetingLink END,
                        teacherId=?, durationMinutes=? WHERE planId=? AND date>=? AND status IN ('PENDING','CONFIRMED')
                        AND occurrenceDate=date AND EXISTS(SELECT 1 FROM TherapyPlan WHERE id=? AND updatedAt=?)`)
                        .bind(therapistId, therapistId, durationMinutes, id, at, id, at),
                ]);
                if (!result[0].meta.changes) return NextResponse.json({ error: 'The plan changed. Reload and retry.' }, { status: 409 });
                const updated = await prisma.therapyPlan.findUniqueOrThrow({ where: { id } });
                const generated = await generatePlanSessions(plan.id, startDate < new Date() ? new Date() : startDate, new Date(Date.now() + GENERATE_AHEAD_DAYS * 86_400_000));
                await recordAudit({
                    actorId: admin.id, actorEmail: admin.email, action: 'therapy.plan.allocate', entity: 'TherapyPlan', entityId: plan.id,
                    before: { therapistId: plan.therapistId, status: plan.status },
                    after: { therapistId, daysOfWeek: updated.daysOfWeek, startTime, durationMinutes },
                    ip: request.headers.get('cf-connecting-ip'),
                });
                if (!plan.therapistId) await notifyTherapistAssigned(plan.userId, therapist.name);
                else if (plan.therapistId !== therapistId) await notifyTherapistAssigned(plan.userId, therapist.name);
                const first = await prisma.booking.findFirst({ where: { planId: plan.id, date: { gte: new Date() }, status: { in: ['PENDING','CONFIRMED'] } }, orderBy: { date: 'asc' }, select: { date: true } });
                if (first) await notifyScheduleAllocated(plan.userId, first.date, plan.user.timezone);
                return NextResponse.json({ plan: updated, generated });
            }

            case 'reassign': {
                const therapistId = str(body.therapistId, { label: 'therapist', min: 1, max: 64 });
                const therapist = await prisma.user.findFirst({
                    where: { id: therapistId, active: true, role: { in: [Role.TEACHER, Role.SUPER_ADMIN] } },
                    select: { id: true, name: true },
                });
                if (!therapist) return NextResponse.json({ error: 'Therapist not found.' }, { status: 400 });
                if (therapistId === plan.therapistId) return NextResponse.json({ plan });
                // Move every future session to the new therapist, refusing a clash in their calendar.
                const future = await prisma.booking.findMany({
                    where: { planId: plan.id, date: { gte: new Date() }, status: { in: ['PENDING', 'CONFIRMED'] } },
                    orderBy: { date: 'asc' },
                    select: { id: true, date: true, durationMinutes: true },
                });
                for (const s of future) {
                    const clashes = await findSessionConflicts({ teacherId: therapistId, when: s.date, durationMinutes: s.durationMinutes || undefined, ignoreBookingId: s.id });
                    if (clashes.length > 0) {
                        return NextResponse.json({ error: `${therapist.name} already has a session overlapping ${s.date.toISOString()}. Clear the clash or pick another therapist.` }, { status: 409 });
                    }
                }
                await prisma.booking.updateMany({ where: { id: { in: future.map((s) => s.id) } }, data: { teacherId: therapistId } });
                const updated = await prisma.therapyPlan.update({ where: { id: plan.id }, data: { therapistId } });
                await recordAudit({
                    actorId: admin.id, actorEmail: admin.email, action: 'therapy.plan.reassign', entity: 'TherapyPlan', entityId: plan.id,
                    before: { therapistId: plan.therapistId }, after: { therapistId }, ip: request.headers.get('cf-connecting-ip'),
                });
                await notifyTherapistAssigned(plan.userId, therapist.name);
                return NextResponse.json({ plan: updated, moved: future.length });
            }

            case 'reschedule': {
                const daysRaw = str(body.daysOfWeek, { label: 'daysOfWeek', min: 1, max: 64 });
                const days = parseDaysOfWeek(daysRaw);
                if (days.length === 0) return NextResponse.json({ error: 'Pick at least one day of the week.' }, { status: 400 });
                const startTime = str(body.startTime, { label: 'startTime', min: 1, max: 5 });
                if (!isValidTime(startTime)) return NextResponse.json({ error: 'startTime must be HH:MM (24h, IST).' }, { status: 400 });
                const durationRaw = optStr(body.durationMinutes, { label: 'durationMinutes', min: 1, max: 4 });
                const durationMinutes = durationRaw ? Math.max(15, Math.min(180, parseInt(durationRaw, 10) || DEFAULT_SESSION_MINUTES)) : plan.durationMinutes || DEFAULT_SESSION_MINUTES;
                const fromDateRaw = optStr(body.fromDate, { label: 'fromDate', min: 1, max: 40 });
                const fromDate = fromDateRaw ? new Date(`${fromDateRaw}T00:00:00+05:30`) : new Date();
                if (!Number.isFinite(+fromDate) || +fromDate < Date.now() - 86_400_000) return NextResponse.json({ error: 'Pick today or a future date.' }, { status: 400 });
                if (plan.status !== 'ACTIVE') return NextResponse.json({ error: 'Only active plans can be rescheduled.' }, { status: 409 });

                // Remove only untouched generated occurrences. A moved one-off session
                // keeps its original occurrenceDate and must survive a reschedule.
                const db = getDb();
                const cutoff = new Date(Math.max(+fromDate, Date.now())).toISOString().replace('Z', '+00:00');
                const staleResult = await db.prepare(`
                    SELECT id FROM Booking
                    WHERE planId=? AND date>=? AND status IN ('PENDING','CONFIRMED')
                      AND remindedAt IS NULL AND occurrenceDate IS NOT NULL
                      AND julianday(occurrenceDate)=julianday(date)
                `).bind(plan.id, cutoff).all<{ id: string }>();
                const stale = staleResult.results ?? [];
                if (stale.length) {
                    await db.prepare(`DELETE FROM Booking WHERE id IN (${stale.map(() => '?').join(',')})`)
                        .bind(...stale.map((s) => s.id)).run();
                }
                const updated = await prisma.therapyPlan.update({
                    where: { id: plan.id },
                    data: { daysOfWeek: daysOfWeekToString(days), sessionsPerWeek: days.length, startTime, durationMinutes },
                });
                const generated = await generatePlanSessions(plan.id, fromDate < new Date() ? new Date() : fromDate, new Date(Date.now() + GENERATE_AHEAD_DAYS * 86_400_000));
                await recordAudit({
                    actorId: admin.id, actorEmail: admin.email, action: 'therapy.plan.reschedule', entity: 'TherapyPlan', entityId: plan.id,
                    before: { daysOfWeek: plan.daysOfWeek, startTime: plan.startTime, durationMinutes: plan.durationMinutes },
                    after: { daysOfWeek: updated.daysOfWeek, startTime, durationMinutes, deleted: stale.length, generated },
                    ip: request.headers.get('cf-connecting-ip'),
                });
                const first = await prisma.booking.findFirst({ where: { planId: plan.id, date: { gte: new Date() }, status: { in: ['PENDING','CONFIRMED'] } }, orderBy: { date: 'asc' }, select: { date: true } });
                if (first) await notifySessionRescheduled(plan.userId, first.date, plan.user.timezone);
                return NextResponse.json({ plan: updated, deleted: stale.length, generated });
            }

            case 'pause': {
                if (plan.status !== 'ACTIVE') return NextResponse.json({ error: 'Only an active plan can be paused.' }, { status: 409 });
                const pausedUntilRaw = optStr(body.pausedUntil, { label: 'pausedUntil', min: 1, max: 40 });
                const pausedUntil = pausedUntilRaw ? new Date(`${pausedUntilRaw}T23:59:59+05:30`) : null;
                // Future sessions are cancelled (the member is told) and regenerated on resume.
                const future = await prisma.booking.findMany({
                    where: { planId: plan.id, date: { gte: new Date() }, status: { in: ['PENDING', 'CONFIRMED'] } },
                    select: { id: true, date: true },
                });
                const db = getDb();
                const at = new Date().toISOString().replace('Z', '+00:00');
                await db.batch([
                    db.prepare("UPDATE TherapyPlan SET status='PAUSED', pausedAt=?, pausedUntil=?, updatedAt=? WHERE id=? AND status='ACTIVE'")
                        .bind(at, pausedUntil?.toISOString() ?? null, at, id),
                    db.prepare("UPDATE Booking SET planHeldStatus=status, status='CANCELLED' WHERE planId=? AND date>=? AND status IN ('CONFIRMED','PENDING') AND EXISTS (SELECT 1 FROM TherapyPlan WHERE id=? AND status='PAUSED')")
                        .bind(id, at, id),
                ]);
                const updated = await prisma.therapyPlan.findUniqueOrThrow({ where: { id } });
                await recordAudit({
                    actorId: admin.id, actorEmail: admin.email, action: 'therapy.plan.pause', entity: 'TherapyPlan', entityId: plan.id,
                    before: { status: plan.status }, after: { status: 'PAUSED', pausedUntil, held: future.length }, ip: request.headers.get('cf-connecting-ip'),
                });
                await notifyPlanPaused(plan.userId);
                return NextResponse.json({ plan: updated, held: future.length });
            }

            case 'resume': {
                if (plan.status !== 'PAUSED') return NextResponse.json({ error: 'Only a paused plan can be resumed.' }, { status: 409 });
                if (!plan.therapistId || !plan.startTime) return NextResponse.json({ error: 'Allocate the plan first.' }, { status: 409 });
                const db = getDb();
                const at = new Date().toISOString().replace('Z', '+00:00');
                const [resumed] = await db.batch([
                    db.prepare(`UPDATE TherapyPlan SET status='ACTIVE', pausedAt=NULL, pausedUntil=NULL, updatedAt=?
                        WHERE id=? AND status='PAUSED' AND NOT EXISTS (
                            SELECT 1 FROM Booking h JOIN Booking b ON (b.teacherId=h.teacherId OR b.userId=h.userId)
                            WHERE h.planId=TherapyPlan.id AND h.planHeldStatus IS NOT NULL AND h.date>=?
                            AND b.status IN ('PENDING','CONFIRMED')
                            AND julianday(b.date)<julianday(h.date)+coalesce(h.durationMinutes,45)/1440.0
                            AND julianday(h.date)<julianday(b.date)+coalesce(b.durationMinutes,45)/1440.0
                        )`).bind(at, id, at),
                    db.prepare("UPDATE Booking SET status=planHeldStatus, planHeldStatus=NULL WHERE planId=? AND date>=? AND planHeldStatus IS NOT NULL AND status='CANCELLED' AND EXISTS (SELECT 1 FROM TherapyPlan WHERE id=? AND status='ACTIVE')")
                        .bind(id, at, id),
                ]);
                if (!resumed.meta.changes) return NextResponse.json({ error: 'Could not resume. Check for an overlapping booking or a changed plan.' }, { status: 409 });
                const updated = await prisma.therapyPlan.findUniqueOrThrow({ where: { id } });
                const generated = await generatePlanSessions(plan.id, new Date(), new Date(Date.now() + GENERATE_AHEAD_DAYS * 86_400_000));
                await recordAudit({
                    actorId: admin.id, actorEmail: admin.email, action: 'therapy.plan.resume', entity: 'TherapyPlan', entityId: plan.id,
                    before: { status: 'PAUSED' }, after: { status: 'ACTIVE', generated }, ip: request.headers.get('cf-connecting-ip'),
                });
                const first = await prisma.booking.findFirst({ where: { planId: plan.id, date: { gte: new Date() }, status: { in: ['PENDING','CONFIRMED'] } }, orderBy: { date: 'asc' }, select: { date: true } });
                await notifyPlanResumed(plan.userId, first?.date ?? null, plan.user.timezone);
                return NextResponse.json({ plan: updated, generated });
            }

            case 'complete': {
                const updated = await prisma.therapyPlan.update({ where: { id: plan.id }, data: { status: 'COMPLETED' } });
                await prisma.booking.updateMany({
                    where: { planId: plan.id, date: { gte: new Date() }, status: { in: ['PENDING', 'CONFIRMED'] } },
                    data: { status: 'CANCELLED' },
                });
                await recordAudit({
                    actorId: admin.id, actorEmail: admin.email, action: 'therapy.plan.complete', entity: 'TherapyPlan', entityId: plan.id,
                    before: { status: plan.status }, after: { status: 'COMPLETED' }, ip: request.headers.get('cf-connecting-ip'),
                });
                await notifyPlanCompleted(plan.userId);
                return NextResponse.json({ plan: updated });
            }

            case 'cancel': {
                const updated = await prisma.therapyPlan.update({ where: { id: plan.id }, data: { status: 'CANCELLED' } });
                const future = await prisma.booking.findMany({
                    where: { planId: plan.id, date: { gte: new Date() }, status: { in: ['PENDING', 'CONFIRMED'] } },
                    select: { id: true, date: true },
                });
                await prisma.booking.updateMany({ where: { id: { in: future.map((s) => s.id) } }, data: { status: 'CANCELLED' } });
                await recordAudit({
                    actorId: admin.id, actorEmail: admin.email, action: 'therapy.plan.cancel', entity: 'TherapyPlan', entityId: plan.id,
                    before: { status: plan.status }, after: { status: 'CANCELLED', cancelled: future.length }, ip: request.headers.get('cf-connecting-ip'),
                });
                for (const s of future) await notifySessionCancelled(plan.userId, s.date, plan.user.timezone);
                return NextResponse.json({ plan: updated, cancelled: future.length });
            }

            default:
                return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
        }
    } catch (error) {
        return handleValidationError(error);
    }
}
