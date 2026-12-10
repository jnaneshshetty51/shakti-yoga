import { NextResponse } from 'next/server';
import { getDb, prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { sendEmail, emailLayout } from '@/lib/email';
import { readJson, str, optStr, ValidationError, handleValidationError } from '@/lib/validation';
import { rateLimit, getClientIp } from '@/lib/rate-limit';
import { recordEvent } from '@/lib/analytics';
import { bookingInstant, availableSlots } from '@/lib/booking';
import { getIntake } from '@/lib/therapy-intake';

const INTAKE_ELIGIBLE = new Set(['RECOMMENDED', 'RECOMMENDED_WITH_CONDITIONS']);

export async function GET() {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    try {
        const bookings = await prisma.booking.findMany({
            where: { userId: session.id },
            include: { teacher: { select: { name: true } } },
            orderBy: { date: 'desc' },
        });
        return NextResponse.json({
            bookings: bookings.map((b) => ({
                id: b.id,
                type: b.type,
                status: b.status,
                date: b.date.toISOString(),
                teacher: b.teacher.name,
                notes: b.notes,
                hasMeetingLink: Boolean(b.meetingLink),
            })),
        });
    } catch (error) {
        console.error('Bookings GET error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function POST(request: Request) {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { allowed, retryAfterSeconds } = await rateLimit(`booking:${getClientIp(request)}`, 15, 60 * 60 * 1000);
    if (!allowed) {
        return NextResponse.json(
            { error: 'Too many booking attempts. Please try again later.' },
            { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
        );
    }

    try {
        const user = await prisma.user.findUnique({ where: { id: session.id } });
        if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

        const body = await readJson(request);
        const dateStr = str(body.date, { label: 'date', pattern: /^\d{4}-\d{2}-\d{2}$/ });
        const slot = str(body.slot, { label: 'slot', min: 5, max: 40 });
        const notes = optStr(body.notes, { label: 'notes', max: 1000 });
        const requestedType = optStr(body.type, { label: 'type', max: 30 });

        const isConsultation = requestedType === 'CONSULTATION' || (!requestedType && user.role !== 'MEMBER_THERAPY');

        if (isConsultation) {
            const existingConsultation = await prisma.booking.findFirst({
                where: {
                    userId: user.id,
                    type: 'CONSULTATION',
                    status: { in: ['PENDING', 'CONFIRMED', 'COMPLETED'] },
                },
            });
            if (existingConsultation) {
                return NextResponse.json(
                    { error: 'You have already booked your free consultation. Your upcoming sessions are under My Therapy.' },
                    { status: 409 },
                );
            }
        } else {
            // Everyday members and Trial users join the group class — they don't book 1:1 sessions.
            // Free trial is strictly 1 Everyday Yoga group class, not a therapy session.
            if (user.role === 'MEMBER_EVERYDAY') {
                return NextResponse.json(
                    { error: 'Your plan is the daily group class — just tap Join on the class, no booking needed.' },
                    { status: 400 },
                );
            }
            if (user.role === 'TRIAL') {
                return NextResponse.json(
                    {
                        error: 'Your free trial includes 1 Everyday Yoga group class, not 1:1 therapy sessions. Subscribe to Yoga Therapy to book personal sessions.',
                        paywall: true,
                    },
                    { status: 403 },
                );
            }
            if (user.role !== 'MEMBER_THERAPY') {
                return NextResponse.json(
                    { error: 'An active Yoga Therapy membership is required to book a session.', paywall: true },
                    { status: 403 },
                );
            }

            // A therapist's recommendation is what a Yoga Therapy plan is actually
            // gated on — credits alone don't mean the member has been cleared for
            // 1:1 sessions yet (or was cleared "with conditions" that still apply).
            const intake = await getIntake(user.id);
            if (!intake || !INTAKE_ELIGIBLE.has(intake.status)) {
                return NextResponse.json(
                    {
                        error: intake && intake.status === 'NOT_RECOMMENDED'
                            ? 'Your therapist has not recommended 1:1 sessions at this time. Please reach out to discuss next steps.'
                            : 'Complete your therapy intake and wait for your therapist’s recommendation before booking a session.',
                    },
                    { status: 403 },
                );
            }

            if (user.credits <= 0) {
                return NextResponse.json(
                    { error: 'You have no 1:1 session credits left. Renew your Yoga Therapy plan to add more.' },
                    { status: 403 },
                );
            }
        }

        let when: Date;
        try {
            when = bookingInstant(dateStr, slot);
        } catch {
            throw new ValidationError('Pick a valid date and time slot.');
        }
        if (when.getTime() < Date.now()) {
            throw new ValidationError('That time has already passed. Pick a later slot.');
        }

        const isTherapy = !isConsultation;

        // Resolve the teacher whose availability covers this slot (fall back to any teacher).
        const teachers = await prisma.user.findMany({ where: { role: 'TEACHER', active: true }, select: { id: true } });
        if (teachers.length === 0) {
            return NextResponse.json({ error: 'No teacher is available right now. Please contact us.' }, { status: 503 });
        }
        let teacherId = teachers[0].id;
        let slotOk = false;
        for (const t of teachers) {
            const open = await availableSlots(t.id, dateStr);
            if (open.some((s) => s.startsWith(slot.split(/\s*[-–]\s*/)[0]))) {
                teacherId = t.id;
                slotOk = true;
                break;
            }
        }
        // If no availability rules exist yet, allow the booking (soft launch) but
        // still block a slot that's already taken — the INSERT below carries that
        // guard itself, so it holds regardless of what this read saw.
        const anyRules = await prisma.teacherAvailability.count({ where: { active: true, teacherId: { in: teachers.map(({ id }) => id) } } });
        if (anyRules > 0 && !slotOk) {
            return NextResponse.json({ error: 'That slot is no longer available. Please pick another.' }, { status: 409 });
        }

        const bookingId = crypto.randomUUID();
        const type = isTherapy ? 'THERAPY_SESSION' : 'CONSULTATION';
        const db = getDb();
        const insert = db.prepare(`
            INSERT INTO Booking (id, userId, teacherId, type, status, date, notes)
            SELECT ?, ?, ?, ?, 'CONFIRMED', ?, ?
            WHERE EXISTS (SELECT 1 FROM User WHERE id = ? AND active = 1 AND (? = 0 OR credits > 0))
              AND NOT EXISTS (SELECT 1 FROM Booking WHERE teacherId = ? AND date = ? AND status <> 'CANCELLED')
              AND (? = 1 OR NOT EXISTS (
                  SELECT 1 FROM Booking WHERE userId = ? AND type = 'CONSULTATION' AND status <> 'CANCELLED'
              ))
        `).bind(
            bookingId, user.id, teacherId, type, when.toISOString(), notes ?? null,
            user.id, Number(isTherapy), teacherId, when.toISOString(), Number(isTherapy), user.id,
        );
        const statements = [insert];
        if (isTherapy) {
            statements.push(db.prepare(`
                UPDATE User SET credits = credits - 1, updatedAt = ?
                WHERE id = ? AND EXISTS (SELECT 1 FROM Booking WHERE id = ?)
            `).bind(new Date().toISOString(), user.id, bookingId));
        }
        const [result] = await db.batch(statements);
        if (result.meta.changes === 0) {
            return NextResponse.json({ error: 'Booking availability changed. Refresh the schedule and try again.' }, { status: 409 });
        }
        const booking = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
        // Read the balance back rather than arithmetic on `user.credits`: that row was
        // fetched before the debit above, so a second booking in this same window (or a
        // pre-existing zero) would print a credits number that isn't true.
        const creditsAfter = isTherapy
            ? (await prisma.user.findUnique({ where: { id: user.id }, select: { credits: true } }))?.credits ?? 0
            : user.credits;

        recordEvent('BOOKING', {
            userId: user.id,
            metadata: { type: booking.type, date: when.toISOString() },
        });

        const whenLabel = when.toLocaleString('en-IN', {
            weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true,
            timeZone: 'Asia/Kolkata',
        });
        sendEmail({
            to: user.email,
            subject: `Session confirmed — ${whenLabel} IST`,
            html: emailLayout(
                `<p>Hi ${user.name.split(' ')[0] || 'there'},</p>
                 <p>Your ${isTherapy ? '1:1 therapy session' : 'consultation'} is confirmed for <strong>${whenLabel} IST</strong>.</p>
                 <p>The Google Meet link will appear on your dashboard shortly before the session. ${isTherapy ? `Credits remaining: <strong>${creditsAfter}</strong>.` : ''}</p>`,
            ),
        }).catch(() => { });

        // Log consultation booking in CRM Lead Activity
        if (isConsultation) {
            const linkedLead = await prisma.lead.findFirst({ where: { linkedUserId: user.id } });
            if (linkedLead) {
                await prisma.leadActivity.create({
                    data: {
                        leadId: linkedLead.id,
                        type: 'NOTE',
                        content: `Booked Free 1:1 Consultation for ${whenLabel} IST`,
                        performedBy: 'system',
                    },
                }).catch(() => {});
                if (linkedLead.status === 'NEW') {
                    await prisma.lead.update({
                        where: { id: linkedLead.id },
                        data: { status: 'CONTACTED' },
                    }).catch(() => {});
                }
            }
        }

        return NextResponse.json({
            success: true,
            booking: { id: booking.id, date: booking.date.toISOString(), status: booking.status },
            creditsRemaining: isTherapy ? user.credits - 1 : user.credits,
        });
    } catch (error) {
        if (error instanceof ValidationError) return handleValidationError(error);
        console.error('Create booking error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
