import { NextResponse } from 'next/server';
import { isPlanKey } from '@/lib/pricing';
import { allowedBatchPlanTypes } from '@/lib/batch-schedule';
import { listActiveRecurringBatches, validateBatchForPlan } from '@/lib/batches';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const rawPlan = (searchParams.get('plan') ?? 'everyday').trim();
    const planKey = isPlanKey(rawPlan) || rawPlan === 'trial' ? rawPlan : 'everyday';
    const rawBatchId = searchParams.get('batch')?.trim() || '';

    try {
        const supportsBatchSelection = allowedBatchPlanTypes(planKey).length > 0;
        const [batches, validation] = await Promise.all([
            listActiveRecurringBatches({ planKey }),
            rawBatchId ? validateBatchForPlan(rawBatchId, planKey) : Promise.resolve(null),
        ]);

        return NextResponse.json(
            {
                planKey,
                supportsBatchSelection,
                selectedBatch: validation?.ok ? validation.batch : null,
                batchError: validation && !validation.ok ? validation.reason : null,
                batches,
            },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Batches API error:', error);
        return NextResponse.json(
            { error: 'Could not load available batches.' },
            { status: 500, headers: { 'Cache-Control': 'no-store' } },
        );
    }
}
