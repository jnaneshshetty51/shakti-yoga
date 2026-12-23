import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { requireDepartment } from '@/lib/admin-auth';
import { recordAudit } from '@/lib/audit';
import { getClientIp } from '@/lib/rate-limit';
import { expandWeekdayTokens, istParts, istToUtc, parseTimeSlot } from '@/lib/batch-schedule';
import {
    assertNoTeacherConflict,
    ensureInstancesDetailed,
    plannedDatesForBatch,
} from '@/lib/class-schedule';
import { PlanType, Role } from '@/generated/prisma/client';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

export async function GET() {
    if (!(await requireDepartment(['TRAINER']))) return forbidden();
    try {
        const now = new Date();
        const today = istParts(now);
        const windowStart = istToUtc(today.year, today.month1, today.day, 0, 0);
        const windowEnd = new Date(windowStart.getTime() + 7 * 86_400_000 - 1);

        const [batches, teachers, windowInstances] = await Promise.all([
            prisma.classBatch.findMany({
                // One-time classes (api/admin/schedule/one-time) are a
                // throwaway batch shape purely to attach a single instance to
                // — they belong in the schedule calendar, not this recurring
                // "Batches" list.
                where: { oneTime: false },
                include: { teacher: { select: { id: true, name: true } } },
                orderBy: { timeSlot: 'asc' },
            }),
            prisma.user.findMany({
                where: { role: 'TEACHER' },
                select: { id: true, name: true },
                orderBy: { name: 'asc' },
            }),
            prisma.classInstance.findMany({
                where: {
                    date: { gte: windowStart, lte: windowEnd },
                    batch: { oneTime: false },
                },
                select: { batchId: true, date: true },
            }),
        ]);

        const countsByBatch = new Map<string, Set<number>>();
        for (const inst of windowInstances) {
            let set = countsByBatch.get(inst.batchId);
            if (!set) {
                set = new Set<number>();
                countsByBatch.set(inst.batchId, set);
            }
            set.add(inst.date.getTime());
        }

        const formattedBatches = batches.map((batch) => {
            const normalizedDays = expandWeekdayTokens(batch.daysOfWeek);
            const planned = batch.active
                ? plannedDatesForBatch({
                      daysOfWeek: normalizedDays,
                      timeSlot: batch.timeSlot,
                      daysAhead: 6,
                      now,
                  })
                : [];
            const seenDates = countsByBatch.get(batch.id);
            const generatedCount = planned.filter((d) => seenDates?.has(d.getTime())).length;
            const expectedCount = planned.length;
            const generationStatus: 'inactive' | 'generated' | 'pending' = !batch.active
                ? 'inactive'
                : generatedCount >= expectedCount
                  ? 'generated'
                  : 'pending';

            return {
                id: batch.id,
                name: batch.name,
                time: `${batch.timeSlot} IST`,
                timeSlot: batch.timeSlot,
                durationMin: batch.durationMin,
                days: normalizedDays,
                daysOfWeek: normalizedDays.join(','),
                planType: batch.planType,
                teacher: batch.teacher.name,
                teacherId: batch.teacherId,
                meetingLink: batch.meetingLink ?? '',
                capacity: batch.capacity ?? '',
                active: batch.active,
                generatedCount,
                expectedCount,
                generationStatus,
            };
        });

        return NextResponse.json({ batches: formattedBatches, teachers });
    } catch (error) {
        console.error('Admin classes API error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

interface BatchInput {
    name?: string;
    timeSlot?: string;
    durationMin?: number | string;
    daysOfWeek?: string;
    planType?: string;
    teacherId?: string;
    meetingLink?: string;
    capacity?: number | string;
    active?: boolean | string;
}

// Group classes are Everyday Yoga only — Yoga Therapy is strictly 1:1 (Booking).
function assertGroupPlan(planType: string) {
    if (planType === 'YOGA_THERAPY') {
        throw new Error('Group classes are Everyday Yoga only. Therapy sessions are booked 1:1.');
    }
    if (!(planType in PlanType)) throw new Error('Invalid plan type');
}

function parseDuration(v: number | string): number {
    const n = Math.trunc(Number(v));
    if (!Number.isFinite(n) || n < 15 || n > 240) throw new Error('Duration must be 15–240 minutes');
    return n;
}

function assertValidTimeSlot(slot: string): string {
    const trimmed = slot.trim();
    parseTimeSlot(trimmed);
    return trimmed;
}

function toData(body: BatchInput) {
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = String(body.name).trim();
    if (body.timeSlot !== undefined) data.timeSlot = assertValidTimeSlot(String(body.timeSlot));
    if (body.durationMin !== undefined) data.durationMin = parseDuration(body.durationMin);
    if (body.daysOfWeek !== undefined) {
        data.daysOfWeek = expandWeekdayTokens(String(body.daysOfWeek));
    }
    if (body.planType !== undefined) {
        assertGroupPlan(body.planType);
        data.planType = body.planType;
    }
    if (body.teacherId !== undefined) data.teacherId = body.teacherId;
    if (body.meetingLink !== undefined) data.meetingLink = String(body.meetingLink).trim() || null;
    if (body.capacity !== undefined) {
        const c = Math.trunc(Number(body.capacity));
        data.capacity = Number.isFinite(c) && c > 0 ? c : null;
    }
    if (body.active !== undefined) data.active = body.active === true || body.active === 'true';
    return data;
}

function revalidateClassesPages() {
    try {
        revalidatePath('/everyday-yoga', 'page');
        revalidatePath('/schedule', 'page');
    } catch {
        // Safe no-op outside Next runtime
    }
}

async function runGenerationForBatch(batchId: string, active: boolean) {
    if (!active) {
        return { status: 'skipped' as const, created: 0, totalInWindow: 0, skippedExisting: 0 };
    }
    try {
        const res = await ensureInstancesDetailed({ daysAhead: 7, batchId });
        return { status: 'generated' as const, ...res };
    } catch (err) {
        console.error('[admin] ensureInstances failed for batch', batchId, err);
        return {
            status: 'failed' as const,
            created: 0,
            totalInWindow: 0,
            skippedExisting: 0,
            error: 'Batch was saved, but generating upcoming schedule occurrences failed. Click Retry Generation to populate the calendar.',
        };
    }
}

export async function POST(request: Request) {
    const admin = await requireDepartment(['TRAINER']);
    if (!admin) return forbidden();
    try {
        const body = await request.json().catch(() => ({}));
        if (!body.name || !body.timeSlot || !body.planType || !body.teacherId) {
            return NextResponse.json({ error: 'Name, time, plan and teacher are required' }, { status: 400 });
        }
        try {
            assertGroupPlan(body.planType);
        } catch (e) {
            return NextResponse.json({ error: e instanceof Error ? e.message : 'Invalid plan type' }, { status: 400 });
        }

        let timeSlot: string;
        try {
            timeSlot = assertValidTimeSlot(String(body.timeSlot));
        } catch {
            return NextResponse.json({ error: 'Time slot must be valid IST time (e.g. 08:30 PM or 06:00 AM).' }, { status: 400 });
        }

        const name = String(body.name).trim();
        const durationMin = body.durationMin === undefined || body.durationMin === '' ? 60 : parseDuration(body.durationMin);
        const daysOfWeek = expandWeekdayTokens(String(body.daysOfWeek ?? ''));
        if (daysOfWeek.length === 0) {
            return NextResponse.json({ error: 'Select at least one weekday (e.g. Mon-Fri or Mon,Wed,Fri).' }, { status: 400 });
        }
        const teacherId = String(body.teacherId).trim();
        const teacher = await prisma.user.findUnique({ where: { id: teacherId }, select: { role: true } });
        if (!teacher || teacher.role !== Role.TEACHER) {
            return NextResponse.json({ error: 'Selected user is not an active teacher.' }, { status: 400 });
        }

        const active = body.active === undefined ? true : body.active === true || body.active === 'true';

        // Safe retry: if an identical recurring batch already exists, ensure its
        // schedule rather than inserting a duplicate batch row.
        const matchingExisting = await prisma.classBatch.findMany({
            where: { name, timeSlot, durationMin, planType: body.planType, teacherId, oneTime: false },
            select: { id: true, daysOfWeek: true, active: true },
        });
        const duplicate = matchingExisting.find(
            (b) => JSON.stringify(expandWeekdayTokens(b.daysOfWeek)) === JSON.stringify(daysOfWeek),
        );
        if (duplicate) {
            const generation = await runGenerationForBatch(duplicate.id, duplicate.active);
            revalidateClassesPages();
            return NextResponse.json({ batch: { id: duplicate.id }, deduplicated: true, generation });
        }

        if (active) {
            const conflict = await assertNoTeacherConflict({ teacherId, timeSlot, durationMin, daysOfWeek });
            if (conflict) return NextResponse.json({ error: conflict }, { status: 409 });
        }

        const batch = await prisma.classBatch.create({
            data: {
                name,
                timeSlot,
                durationMin,
                planType: body.planType,
                teacherId,
                meetingLink: typeof body.meetingLink === 'string' && body.meetingLink.trim() ? body.meetingLink.trim() : null,
                capacity: body.capacity && Number(body.capacity) > 0 ? Math.trunc(Number(body.capacity)) : null,
                daysOfWeek,
                active,
            },
        });
        await recordAudit({
            actorId: admin.id, actorEmail: admin.email, ip: getClientIp(request),
            action: 'class.batch.create', entity: 'ClassBatch', entityId: batch.id,
            after: { name: batch.name, timeSlot, durationMin, teacherId, daysOfWeek },
        });

        const generation = await runGenerationForBatch(batch.id, batch.active);
        revalidateClassesPages();
        return NextResponse.json({ batch: { id: batch.id }, generation });
    } catch (error) {
        console.error('Admin classes POST error:', error);
        return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not create class' }, { status: 500 });
    }
}

export async function PATCH(request: Request) {
    const admin = await requireDepartment(['TRAINER']);
    if (!admin) return forbidden();
    try {
        const body = await request.json().catch(() => ({}));
        if (!body.id) return NextResponse.json({ error: 'Missing class id' }, { status: 400 });
        const before = await prisma.classBatch.findUnique({
            where: { id: body.id },
            select: { name: true, meetingLink: true, timeSlot: true, durationMin: true, daysOfWeek: true, teacherId: true, active: true },
        });
        if (!before) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

        const patch = toData(body);
        const resultingActive = (patch.active as boolean) ?? before.active;
        if (resultingActive) {
            const conflict = await assertNoTeacherConflict({
                teacherId: (patch.teacherId as string) ?? before.teacherId,
                timeSlot: (patch.timeSlot as string) ?? before.timeSlot,
                durationMin: (patch.durationMin as number) ?? before.durationMin,
                daysOfWeek: (patch.daysOfWeek as string[]) ?? before.daysOfWeek,
                excludeId: body.id,
            });
            if (conflict) return NextResponse.json({ error: conflict }, { status: 409 });
        }

        const batch = await prisma.classBatch.update({ where: { id: body.id }, data: patch });
        await recordAudit({
            actorId: admin.id, actorEmail: admin.email, ip: getClientIp(request),
            action: 'class.batch.update', entity: 'ClassBatch', entityId: body.id,
            before, after: { name: batch.name, meetingLink: batch.meetingLink, timeSlot: batch.timeSlot, teacherId: batch.teacherId, active: batch.active },
        });

        const generation = await runGenerationForBatch(batch.id, batch.active);
        revalidateClassesPages();
        return NextResponse.json({ batch: { id: batch.id }, generation });
    } catch (error) {
        console.error('Admin classes PATCH error:', error);
        return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not update class' }, { status: 500 });
    }
}

export async function DELETE(request: Request) {
    const admin = await requireDepartment(['TRAINER']);
    if (!admin) return forbidden();
    try {
        const id = new URL(request.url).searchParams.get('id');
        if (!id) return NextResponse.json({ error: 'Missing class id' }, { status: 400 });
        const before = await prisma.classBatch.findUnique({ where: { id }, select: { name: true, timeSlot: true } });
        await prisma.$transaction([
            prisma.classInstance.deleteMany({ where: { batchId: id } }),
            prisma.classBatch.delete({ where: { id } }),
        ]);
        await recordAudit({
            actorId: admin.id, actorEmail: admin.email, ip: getClientIp(request),
            action: 'class.batch.delete', entity: 'ClassBatch', entityId: id, before,
        });
        revalidateClassesPages();
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Admin classes DELETE error:', error);
        return NextResponse.json({ error: 'Could not delete class' }, { status: 500 });
    }
}
