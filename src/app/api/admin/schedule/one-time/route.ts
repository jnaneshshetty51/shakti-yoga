import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getDb } from '@/lib/d1';
import { requireDepartment } from '@/lib/admin-auth';
import { recordAudit } from '@/lib/audit';
import { getClientIp } from '@/lib/rate-limit';
import { assertNoInstanceConflict } from '@/lib/class-schedule';
import {
    createOneTimeClassAtomic,
    describeOneTimeSaveError,
    parseOneTimeIstDate,
} from '@/lib/one-time-class';
import { Role } from '@/generated/prisma/client';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

function normalizeMeetingLink(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
    if (typeof raw !== 'string') return { ok: true, value: null };
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: null };
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return { ok: false, error: 'Google Meet link must start with https:// or http://.' };
        }
        return { ok: true, value: trimmed };
    } catch {
        return { ok: false, error: 'Please enter a valid Google Meet link (including https://).' };
    }
}

/**
 * Create a genuine one-off class in a single atomic D1 batch: one `oneTime`
 * Everyday Yoga ClassBatch plus its single ClassInstance. Recurring batches
 * remain untouched, and retries with identical details deduplicate cleanly.
 */
export async function POST(request: Request) {
    const admin = await requireDepartment(['TRAINER']);
    if (!admin) return forbidden();

    try {
        const body = await request.json().catch(() => ({}));
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const teacherId = typeof body.teacherId === 'string' ? body.teacherId.trim() : '';
        const rawDuration = body.durationMin === '' || body.durationMin == null ? 60 : Number(body.durationMin);
        const durationMin = Number.isFinite(rawDuration) ? Math.trunc(rawDuration) : NaN;
        const rawCapacity = body.capacity === '' || body.capacity == null ? null : Number(body.capacity);
        const capacity = rawCapacity == null ? null : Number.isFinite(rawCapacity) ? Math.trunc(rawCapacity) : NaN;
        const openAccess = body.openAccess === true;

        if (!name || !teacherId || !body.date) {
            return NextResponse.json({ error: 'Name, teacher and date/time are required.' }, { status: 400 });
        }
        if (!Number.isInteger(durationMin) || durationMin < 5 || durationMin > 480) {
            return NextResponse.json({ error: 'Duration must be between 5 and 480 minutes.' }, { status: 400 });
        }
        if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000)) {
            return NextResponse.json({ error: 'Capacity must be a positive whole number.' }, { status: 400 });
        }
        const linkCheck = normalizeMeetingLink(body.meetingLink);
        if (!linkCheck.ok) {
            return NextResponse.json({ error: linkCheck.error }, { status: 400 });
        }
        const meetingLink = linkCheck.value;

        const date = parseOneTimeIstDate(body.date);
        if (!date) {
            return NextResponse.json({ error: 'Invalid date/time. Enter a valid IST date and time.' }, { status: 400 });
        }

        const teacher = await prisma.user.findUnique({ where: { id: teacherId }, select: { role: true } });
        if (!teacher || teacher.role !== Role.TEACHER) {
            return NextResponse.json({ error: 'Selected user is not an active teacher.' }, { status: 400 });
        }

        // Safe idempotent retry: if an identical scheduled one-time class
        // already exists for this teacher and instant, return it instead of
        // creating duplicates or failing a retry with a self-conflict.
        const existing = await prisma.classInstance.findFirst({
            where: {
                date,
                status: 'Scheduled',
                batch: {
                    oneTime: true,
                    active: true,
                    name,
                    teacherId,
                    planType: 'EVERYDAY_YOGA',
                    durationMin,
                    openAccess,
                },
            },
            select: { id: true, batchId: true },
        });
        if (existing) {
            return NextResponse.json({
                batch: { id: existing.batchId },
                instance: { id: existing.id },
                deduplicated: true,
            });
        }

        const conflict = await assertNoInstanceConflict({ teacherId, date, durationMin });
        if (conflict) return NextResponse.json({ error: conflict }, { status: 409 });

        const created = await createOneTimeClassAtomic(getDb(), {
            name,
            teacherId,
            date,
            durationMin,
            capacity,
            meetingLink,
            openAccess,
        });

        await recordAudit({
            actorId: admin.id,
            actorEmail: admin.email,
            ip: getClientIp(request),
            action: 'class.instance.create_one_time',
            entity: 'ClassInstance',
            entityId: created.instanceId,
            after: { name, teacherId, date, durationMin, capacity, openAccess },
        });

        return NextResponse.json({
            batch: { id: created.batchId },
            instance: { id: created.instanceId },
        });
    } catch (error) {
        console.error('Admin one-time class POST error:', error);
        const mapped = describeOneTimeSaveError(error);
        return NextResponse.json({ error: mapped.message }, { status: mapped.status });
    }
}
