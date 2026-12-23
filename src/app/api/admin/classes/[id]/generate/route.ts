import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { requireDepartment } from '@/lib/admin-auth';
import { recordAudit } from '@/lib/audit';
import { getClientIp } from '@/lib/rate-limit';
import { assertNoTeacherConflict, ensureInstancesDetailed } from '@/lib/class-schedule';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

/**
 * Retryable idempotent generation of upcoming 7-day ClassInstance rows for
 * an existing recurring batch. Never creates a duplicate batch, and preserves
 * any existing, cancelled, or manually edited occurrences.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
    const admin = await requireDepartment(['TRAINER']);
    if (!admin) return forbidden();
    const { id } = await ctx.params;

    try {
        const batch = await prisma.classBatch.findUnique({
            where: { id },
            select: {
                id: true,
                name: true,
                timeSlot: true,
                durationMin: true,
                daysOfWeek: true,
                teacherId: true,
                active: true,
                oneTime: true,
            },
        });
        if (!batch || batch.oneTime) {
            return NextResponse.json({ error: 'Recurring class batch not found.' }, { status: 404 });
        }
        if (!batch.active) {
            return NextResponse.json({
                generation: {
                    status: 'skipped',
                    created: 0,
                    totalInWindow: 0,
                    skippedExisting: 0,
                    reason: 'Batch is inactive. Activate it before generating schedule occurrences.',
                },
            });
        }

        const conflict = await assertNoTeacherConflict({
            teacherId: batch.teacherId,
            timeSlot: batch.timeSlot,
            durationMin: batch.durationMin,
            daysOfWeek: batch.daysOfWeek,
            excludeId: batch.id,
        });
        if (conflict) {
            return NextResponse.json(
                { error: conflict, generation: { status: 'failed', created: 0, error: conflict } },
                { status: 409 },
            );
        }

        const result = await ensureInstancesDetailed({ daysAhead: 7, batchId: batch.id });
        await recordAudit({
            actorId: admin.id,
            actorEmail: admin.email,
            ip: getClientIp(request),
            action: 'class.batch.generate_instances',
            entity: 'ClassBatch',
            entityId: batch.id,
            after: result,
        });

        try {
            revalidatePath('/everyday-yoga', 'page');
            revalidatePath('/schedule', 'page');
        } catch {}

        return NextResponse.json({
            generation: { status: 'generated', ...result },
        });
    } catch (error) {
        console.error('Admin batch generate POST error:', error);
        return NextResponse.json(
            {
                error: 'Could not generate class occurrences. Your batch settings are saved; please retry.',
                generation: { status: 'failed', created: 0, error: 'Database generation failed' },
            },
            { status: 500 },
        );
    }
}
