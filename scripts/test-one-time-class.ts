import assert from 'node:assert/strict';
import { getPlatformProxy } from 'wrangler';
import { PrismaD1 } from '@prisma/adapter-d1';
import { PrismaClient } from '../src/generated/prisma-node/client';
import { useScriptDb } from '../src/lib/prisma';
import { assertNoInstanceConflict } from '../src/lib/class-schedule';
import { createOneTimeClassAtomic, parseOneTimeIstDate } from '../src/lib/one-time-class';

async function main() {
    const proxy = await getPlatformProxy<CloudflareEnv>();
    const client = new PrismaClient({ adapter: new PrismaD1(proxy.env.DB) });
    useScriptDb(proxy.env.DB, client);

    try {
        const tag = crypto.randomUUID().slice(0, 8);
        const teacher = await client.user.create({
            data: {
                name: `OneTime Teacher ${tag}`,
                email: `onetime-teacher-${tag}@example.test`,
                role: 'TEACHER',
            },
        });
        const recurring = await client.classBatch.create({
            data: {
                name: `Recurring Control ${tag}`,
                planType: 'EVERYDAY_YOGA',
                daysOfWeek: ['Mon', 'Wed', 'Fri'],
                timeSlot: '07:00 AM',
                durationMin: 60,
                teacherId: teacher.id,
                oneTime: false,
                active: true,
            },
        });

        const recurringBefore = await client.classBatch.findMany({
            where: { oneTime: false },
            select: { id: true, name: true, timeSlot: true, active: true },
            orderBy: { id: 'asc' },
        });

        // 1. Force the 2nd statement (ClassInstance insert) to fail inside D1 batch
        //    and prove D1 rolls back the 1st statement (ClassBatch insert) cleanly.
        const rollbackName = `Rollback Test ${tag}`;
        const rollbackDate = parseOneTimeIstDate('2026-12-27T06:00')!;
        await assert.rejects(
            () =>
                createOneTimeClassAtomic(
                    proxy.env.DB,
                    {
                        name: rollbackName,
                        teacherId: teacher.id,
                        date: rollbackDate,
                        durationMin: 60,
                        capacity: null,
                        meetingLink: 'https://meet.google.com/abc-defg-hij',
                        openAccess: false,
                    },
                    {
                        batchId: `otb_fail_${tag}`,
                        instanceId: `oti_fail_${tag}`,
                        overrideInstanceStmt: (db, ids) =>
                            db
                                .prepare(
                                    `INSERT INTO "ClassInstance" ("id", "batchId", "date", "status") VALUES (?1, ?2, ?3, ?4)`,
                                )
                                .bind(ids.instanceId, 'nonexistent_batch_fk', rollbackDate.toISOString(), 'Scheduled'),
                    },
                ),
        );

        const leakedBatch = await client.classBatch.findUnique({ where: { id: `otb_fail_${tag}` } });
        const leakedInst = await client.classInstance.findUnique({ where: { id: `oti_fail_${tag}` } });
        assert.equal(leakedBatch, null, 'ClassBatch must roll back when ClassInstance insert fails');
        assert.equal(leakedInst, null, 'ClassInstance must not exist when insert fails');

        // 2. Real atomic creation at 06:00 AM IST -> 00:30:00Z, members-only, 60 min
        const intendedIst = parseOneTimeIstDate('2026-12-28T06:00')!;
        assert.equal(intendedIst.toISOString(), '2026-12-28T00:30:00.000Z');
        const created = await createOneTimeClassAtomic(proxy.env.DB, {
            name: `Members Special ${tag}`,
            teacherId: teacher.id,
            date: intendedIst,
            durationMin: 60,
            capacity: null,
            meetingLink: 'https://meet.google.com/one-time-test',
            openAccess: false,
        });

        const savedBatch = await client.classBatch.findUnique({ where: { id: created.batchId } });
        const savedInstance = await client.classInstance.findUnique({ where: { id: created.instanceId } });
        assert.ok(savedBatch && savedInstance);
        assert.equal(savedBatch.oneTime, true);
        assert.equal(savedBatch.openAccess, false);
        assert.equal(savedBatch.planType, 'EVERYDAY_YOGA');
        assert.equal(savedBatch.durationMin, 60);
        assert.equal(savedBatch.timeSlot, '06:00 AM');
        assert.deepEqual(savedBatch.daysOfWeek, ['Mon']);
        assert.equal(savedInstance.date.toISOString(), '2026-12-28T00:30:00.000Z');
        assert.equal(savedInstance.meetingLink, 'https://meet.google.com/one-time-test');

        // 3. Conflict check preserves overlapping teacher rejection
        const conflict = await assertNoInstanceConflict({
            teacherId: teacher.id,
            date: new Date('2026-12-28T00:45:00.000Z'), // overlaps 06:00-07:00 IST
            durationMin: 60,
        });
        assert.ok(conflict && conflict.includes(`Members Special ${tag}`));

        // 4. Recurring batches remain completely unchanged
        const recurringAfter = await client.classBatch.findMany({
            where: { oneTime: false },
            select: { id: true, name: true, timeSlot: true, active: true },
            orderBy: { id: 'asc' },
        });
        assert.deepEqual(recurringAfter, recurringBefore);

        // Clean up test rows
        await client.classInstance.delete({ where: { id: created.instanceId } });
        await client.classBatch.delete({ where: { id: created.batchId } });
        await client.classBatch.delete({ where: { id: recurring.id } });
        await client.user.delete({ where: { id: teacher.id } });

        console.log('PASS D1_ONE_TIME_ATOMIC_AND_ROLLBACK');
    } finally {
        await client.$disconnect();
        useScriptDb(undefined);
        await proxy.dispose();
    }
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
