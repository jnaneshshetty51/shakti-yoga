import { prisma } from '@/lib/prisma';
import { getPlan, isPlanKey } from '@/lib/pricing';
import {
    allowedBatchPlanTypes,
    buildTimesForBatch,
    type EverydayBatch,
} from '@/lib/batch-schedule';

export interface BatchRecord {
    id: string;
    name: string;
    planType: string;
    daysOfWeek: string[];
    timeSlot: string;
    durationMin: number;
    active: boolean;
    oneTime: boolean;
    teacher: { name: string } | null;
}

export function toEverydayBatch(batch: BatchRecord, referenceDate?: Date): EverydayBatch {
    const { schedule } = buildTimesForBatch(batch.timeSlot, batch.durationMin, batch.daysOfWeek, referenceDate);
    return {
        id: batch.id,
        name: batch.name,
        planType: batch.planType,
        durationMin: batch.durationMin,
        teacherName: batch.teacher?.name ?? null,
        daysOfWeek: batch.daysOfWeek,
        timeSlot: batch.timeSlot,
        schedule,
    };
}

export async function listActiveRecurringBatches(options?: {
    planKey?: string;
    referenceDate?: Date;
}): Promise<EverydayBatch[]> {
    const allowed = options?.planKey ? allowedBatchPlanTypes(options.planKey) : null;
    if (allowed && allowed.length === 0) return [];

    const rawBatches = await prisma.classBatch.findMany({
        where: {
            active: true,
            oneTime: false,
            ...(allowed ? { planType: { in: allowed as never[] } } : {}),
        },
        include: { teacher: { select: { name: true } } },
    });

    return rawBatches
        .map((b) => ({
            startMin: buildTimesForBatch(b.timeSlot, b.durationMin, b.daysOfWeek, options?.referenceDate).startMin,
            batch: toEverydayBatch(b, options?.referenceDate),
        }))
        .sort((a, b) => a.startMin - b.startMin)
        .map((x) => x.batch);
}

export type BatchValidationResult =
    | { ok: true; batch: EverydayBatch }
    | { ok: false; status: number; reason: string };

/**
 * Pure validator used by both the server route and unit tests: checks that a
 * batch record exists, is active and recurring, and matches the target plan.
 */
export function evaluateBatchForPlan(
    batch: BatchRecord | null,
    planKey: string,
    referenceDate?: Date,
): BatchValidationResult {
    const allowed = allowedBatchPlanTypes(planKey);
    if (allowed.length === 0) {
        return {
            ok: false,
            status: 400,
            reason: 'This plan includes 1:1 sessions scheduled individually with your therapist rather than group batches.',
        };
    }
    if (!batch) {
        return {
            ok: false,
            status: 404,
            reason: 'The selected batch could not be found. Please choose an active batch.',
        };
    }
    if (!batch.active || batch.oneTime) {
        return {
            ok: false,
            status: 400,
            reason: `The "${batch.name}" batch is no longer active. Please select another batch.`,
        };
    }
    if (!allowed.includes(batch.planType)) {
        const planName = isPlanKey(planKey) || planKey === 'trial' ? getPlan(planKey).name : planKey;
        return {
            ok: false,
            status: 400,
            reason: `The "${batch.name}" batch is not available for the ${planName} plan. Please select another batch.`,
        };
    }
    return { ok: true, batch: toEverydayBatch(batch, referenceDate) };
}

export async function validateBatchForPlan(
    batchId: string,
    planKey: string,
    referenceDate?: Date,
): Promise<BatchValidationResult> {
    const allowed = allowedBatchPlanTypes(planKey);
    if (allowed.length === 0) {
        return evaluateBatchForPlan(null, planKey, referenceDate);
    }
    const batch = await prisma.classBatch.findUnique({
        where: { id: batchId },
        include: { teacher: { select: { name: true } } },
    });
    return evaluateBatchForPlan(batch, planKey, referenceDate);
}
