import { prisma } from '@/lib/prisma';
import { parseTimeSlot, istToUtc, istParts } from '@/lib/class-schedule';
import { recordEvent } from '@/lib/analytics';
import { sendEmail, emailLayout } from '@/lib/email';

/** "08:00 AM - 08:45 AM" or "08:00 AM" -> minutes-from-midnight of the start. */
export function slotStartMinutes(slot: string): number {
    const start = slot.split(/\s*[-–]\s*/)[0];
    const { hour, minute } = parseTimeSlot(start);
    return hour * 60 + minute;
}

/** Combine a "YYYY-MM-DD" IST calendar date + a slot string into the UTC start instant. */
export function bookingInstant(dateStr: string, slot: string): Date {
    const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new Error('date must be YYYY-MM-DD');
    const mins = slotStartMinutes(slot);
    return istToUtc(Number(m[1]), Number(m[2]), Number(m[3]), Math.floor(mins / 60), mins % 60);
}

/** "HH:MM" -> minutes from midnight. */
function hm(t: string): number {
    const m = t.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return NaN;
    return Number(m[1]) * 60 + Number(m[2]);
}
function fmtHM(mins: number): string {
    const h = Math.floor(mins / 60);
    const suf = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')} ${suf}`;
}

/**
 * Open 1:1 slots for a teacher on an IST calendar date, from TeacherAvailability
 * minus the slots already taken by a live booking. Returns slot label strings
 * like "09:00 AM - 09:45 AM".
 */
export async function availableSlots(teacherId: string, dateStr: string): Promise<string[]> {
    const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return [];
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const wk = istParts(istToUtc(y, mo, d, 12, 0)).weekday;

    const rules = await prisma.teacherAvailability.findMany({
        where: {
            teacherId,
            active: true,
            OR: [
                { dayOfWeek: wk, date: null },
                { date: istToUtc(y, mo, d, 0, 0) },
            ],
        },
    });
    if (rules.length === 0) return [];

    // day bounds in UTC (IST midnight to next IST midnight)
    const dayStart = istToUtc(y, mo, d, 0, 0).getTime();
    const dayEnd = dayStart + 24 * 3_600_000;
    const taken = await prisma.booking.findMany({
        where: {
            teacherId,
            status: { in: ['PENDING', 'CONFIRMED'] },
            date: { gte: new Date(dayStart), lt: new Date(dayEnd) },
        },
        select: { date: true },
    });
    const takenMins = new Set(taken.map((b) => Math.round((b.date.getTime() - dayStart) / 60_000)));

    const now = Date.now();
    const out: string[] = [];
    for (const r of rules) {
        const from = hm(r.startTime), to = hm(r.endTime);
        if (Number.isNaN(from) || Number.isNaN(to)) continue;
        for (let t = from; t + r.slotMinutes <= to; t += r.slotMinutes) {
            if (takenMins.has(t)) continue;
            if (istToUtc(y, mo, d, Math.floor(t / 60), t % 60).getTime() < now) continue;
            out.push(`${fmtHM(t)} - ${fmtHM(t + r.slotMinutes)}`);
        }
    }
    return [...new Set(out)].sort();
}

interface CancelResult {
    ok: boolean;
    status: number;
    error?: string;
    creditsRestored?: number;
}

/**
 * Cancel a booking. Restores the therapy credit when the rules allow:
 *  - staff/teacher cancel: always refund
 *  - member cancel >= 24h before start: refund
 *  - member cancel < 24h before start: no refund
 * Idempotent: a booking already CANCELLED/COMPLETED/NO_SHOW is left as-is.
 */
export async function cancelBooking(
    bookingId: string,
    opts: { actorUserId: string; byStaff: boolean },
): Promise<CancelResult> {
    const result = await prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findUnique({
            where: { id: bookingId },
            include: { user: { select: { email: true, name: true } } },
        });
        if (!booking) return { ok: false as const, status: 404, error: 'Booking not found' };

        if (!opts.byStaff && booking.userId !== opts.actorUserId) {
            return { ok: false as const, status: 403, error: 'Not your booking' };
        }
        if (booking.status !== 'PENDING' && booking.status !== 'CONFIRMED') {
            return { ok: false as const, status: 409, error: `Booking is already ${booking.status.toLowerCase()}.` };
        }

        const isTherapy = booking.type === 'THERAPY_SESSION';
        const hoursOut = (booking.date.getTime() - Date.now()) / 3_600_000;
        const refund = isTherapy && !booking.planId && (opts.byStaff || hoursOut >= 24);

        // Claim the cancellation with a conditional write. The status check above
        // is only a read: two concurrent cancels can both pass it, and an
        // unconditional update would let each of them refund a credit. D1 applies
        // this single UPDATE...WHERE as one write, so exactly one wins — which is
        // why the claim is a guarded update rather than a reliance on the
        // $transaction wrapper (the D1 adapter runs these as individual statements).
        const claimed = await tx.booking.updateMany({
            where: { id: bookingId, status: { in: ['PENDING', 'CONFIRMED'] } },
            data: { status: 'CANCELLED' },
        });
        if (claimed.count === 0) {
            return { ok: false as const, status: 409, error: 'Booking is already cancelled.' };
        }

        let creditsRestored = 0;
        if (refund) {
            const u = await tx.user.update({
                where: { id: booking.userId },
                data: { credits: { increment: 1 } },
                select: { credits: true },
            });
            creditsRestored = 1;
            void u;
        }

        recordEvent('BOOKING_CANCELLED', {
            userId: booking.userId,
            metadata: { byStaff: opts.byStaff, refunded: refund },
        });

        return { ok: true as const, status: 200, creditsRestored, booking };
    });

    // Send once the cancellation is actually written — a confirmation email is
    // created on booking (see api/bookings POST) but cancellation never sent one,
    // leaving members with no record of the cancellation or credit refund.
    if (result.ok) {
        const { booking, creditsRestored } = result;
        const whenLabel = booking.date.toLocaleString('en-IN', {
            weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true,
            timeZone: 'Asia/Kolkata',
        });
        const sessionLabel = booking.type === 'THERAPY_SESSION' ? '1:1 therapy session' : 'consultation';
        sendEmail({
            to: booking.user.email,
            subject: `Session cancelled — ${whenLabel} IST`,
            html: emailLayout(
                opts.byStaff
                    ? `<p>Hi ${booking.user.name.split(' ')[0] || 'there'},</p>
                       <p>We've had to cancel your ${sessionLabel} on <strong>${whenLabel} IST</strong>.</p>
                       ${creditsRestored ? '<p>Your session credit has been returned — please rebook a time that works for you.</p>' : ''}`
                    : `<p>Hi ${booking.user.name.split(' ')[0] || 'there'},</p>
                       <p>Your ${sessionLabel} on <strong>${whenLabel} IST</strong> has been cancelled.</p>
                       ${creditsRestored ? '<p>Your session credit has been returned.</p>' : ''}`,
            ),
        }).catch(() => { });
    }

    return result;
}
