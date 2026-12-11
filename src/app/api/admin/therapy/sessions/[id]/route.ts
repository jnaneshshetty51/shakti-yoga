import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireDepartment } from '@/lib/admin-auth';
import { recordAudit } from '@/lib/audit';
import { readJson, str, optStr, handleValidationError } from '@/lib/validation';
import { findSessionConflicts, DEFAULT_SESSION_MINUTES } from '@/lib/therapy';
import { notifySessionRescheduled, notifySessionCancelled } from '@/lib/therapy-notify';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

/**
 * PATCH /api/admin/therapy/sessions/[id] — move or cancel ONE allocated
 * session. Body: { action: 'reschedule', date: 'YYYY-MM-DD', startTime: 'HH:MM' }
 * or { action: 'cancel' }. The plan recurrence itself is untouched.
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
    const admin = await requireDepartment('THERAPIST');
    if (!admin) return forbidden();
    const { id } = await ctx.params;
    try {
        const body = await readJson(request);
        const action = str(body.action, { label: 'action', min: 1, max: 20 });
        const booking = await prisma.booking.findUnique({
            where: { id },
            include: {
                user: { select: { id: true, name: true, timezone: true } },
                teacher: { select: { id: true, name: true } },
            },
        });
        if (!booking?.planId || booking.type !== 'THERAPY_SESSION') {
            return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
        }

        if (!['PENDING','CONFIRMED'].includes(booking.status)) return NextResponse.json({ error: 'This session is no longer active.' }, { status: 409 });
        if (action === 'cancel') {
            if (booking.status === 'CANCELLED' || booking.status === 'COMPLETED') {
                return NextResponse.json({ error: `Session is already ${booking.status.toLowerCase()}.` }, { status: 409 });
            }
            const updated = await prisma.booking.update({ where: { id }, data: { status: 'CANCELLED' } });
            await recordAudit({
                actorId: admin.id, actorEmail: admin.email, action: 'therapy.session.cancel', entity: 'Booking', entityId: id,
                before: { status: booking.status, date: booking.date }, after: { status: 'CANCELLED' }, ip: request.headers.get('cf-connecting-ip'),
            });
            await notifySessionCancelled(booking.userId, booking.date, booking.user.timezone);
            return NextResponse.json({ booking: updated });
        }

        if (action === 'reschedule') {
            const date = optStr(body.date, { label: 'date', min: 1, max: 10 });
            const startTime = str(body.startTime, { label: 'startTime', min: 1, max: 5 });
            if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
                return NextResponse.json({ error: 'date=YYYY-MM-DD required.' }, { status: 400 });
            }
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) {
                return NextResponse.json({ error: 'startTime must be HH:MM (24h, IST).' }, { status: 400 });
            }
            // New instant: the given IST date at HH:MM IST.
            const [y, mo, d] = date.split('-').map(Number);
            const [h, mi] = startTime.split(':').map(Number);
            const when = new Date(Date.UTC(y, mo - 1, d, h, mi, 0) - (5 * 60 + 30) * 60_000);
            if (Number.isNaN(when.getTime()) || when.getTime() < Date.now()) {
                return NextResponse.json({ error: 'Pick a future date and time.' }, { status: 400 });
            }
            const duration = booking.durationMinutes || DEFAULT_SESSION_MINUTES;
            const clashes = await findSessionConflicts({
                teacherId: booking.teacherId,
                userId: booking.userId,
                when,
                durationMinutes: duration,
                ignoreBookingId: id,
            });
            if (clashes.length > 0) {
                const who = clashes.map((c) => c.who).join(' and ');
                return NextResponse.json({ error: `That slot clashes with an existing session for the ${who}. Pick another time.` }, { status: 409 });
            }
            const updated = await prisma.booking.update({ where: { id }, data: { date: when, durationMinutes: duration, remindedAt: null } });
            await recordAudit({
                actorId: admin.id, actorEmail: admin.email, action: 'therapy.session.reschedule', entity: 'Booking', entityId: id,
                before: { date: booking.date }, after: { date: when }, ip: request.headers.get('cf-connecting-ip'),
            });
            await notifySessionRescheduled(booking.userId, when, booking.user.timezone);
            return NextResponse.json({ booking: updated });
        }

        return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    } catch (error) {
        return handleValidationError(error);
    }
}
