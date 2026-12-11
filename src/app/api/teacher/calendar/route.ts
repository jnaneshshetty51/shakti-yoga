import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireTeacher } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

/**
 * GET /api/teacher/calendar?view=day|week|month&date=YYYY-MM-DD
 * The therapist's own 1:1 sessions for a day, week or month (IST calendar
 * days). Each row carries the member's name, the plan it belongs to and its
 * attendance status so the calendar view can mark completed/no-show.
 */
export async function GET(request: Request) {
    const session = await requireTeacher();
    if (!session) return forbidden();

    const url = new URL(request.url);
    const view = url.searchParams.get('view') === 'day' || url.searchParams.get('view') === 'month' ? url.searchParams.get('view')! : 'week';
    const IST = 5.5 * 3_600_000;
    const date = url.searchParams.get('date') ?? new Date(Date.now() + IST).toISOString().slice(0, 10);
    const anchor = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+anchor) || anchor.toISOString().slice(0, 10) !== date) {
        return NextResponse.json({ error: 'Pick a valid calendar date.' }, { status: 400 });
    }
    const dayStartUtc = (d: Date) => new Date(d.getTime() - IST);

    let start: Date;
    let end: Date;
    if (view === 'day') {
        start = dayStartUtc(anchor);
        end = new Date(start.getTime() + 86_400_000);
    } else if (view === 'week') {
        const dow = anchor.getUTCDay();
        const weekStart = new Date(anchor.getTime() - dow * 86_400_000);
        start = dayStartUtc(weekStart);
        end = new Date(start.getTime() + 7 * 86_400_000);
    } else {
        const y = anchor.getUTCFullYear();
        const m = anchor.getUTCMonth();
        start = dayStartUtc(new Date(Date.UTC(y, m, 1)));
        end = dayStartUtc(new Date(Date.UTC(y, m + 1, 1)));
    }

    const sessions = await prisma.booking.findMany({
        where: { teacherId: session.id, date: { gte: start, lt: end }, type: 'THERAPY_SESSION' },
        include: {
            user: { select: { id: true, name: true, email: true } },
        },
        orderBy: { date: 'asc' },
    });

    const byMember = new Map<string, { id: string; name: string; email: string; count: number }>();
    for (const s of sessions) {
        const cur = byMember.get(s.userId) ?? { id: s.userId, name: s.user?.name ?? 'Member', email: s.user?.email ?? '', count: 0 };
        cur.count += 1;
        byMember.set(s.userId, cur);
    }

    return NextResponse.json({
        view,
        from: start.toISOString(),
        to: end.toISOString(),
        sessions: sessions.map((s) => ({
            id: s.id,
            memberId: s.userId,
            member: s.user?.name ?? 'Member',
            memberEmail: s.user?.email ?? '',
            planId: s.planId,
            at: s.date.toISOString(),
            durationMinutes: s.durationMinutes ?? 45,
            status: s.status,
            notes: s.notes ?? '',
            hasLink: Boolean(s.meetingLink),
        })),
        members: [...byMember.values()].sort((a, b) => b.count - a.count),
    });
}
