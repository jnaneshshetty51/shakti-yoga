import assert from 'node:assert/strict';
import { getPlatformProxy } from 'wrangler';
import { PrismaD1 } from '@prisma/adapter-d1';
import { PrismaClient } from '../src/generated/prisma-node/client';
import { useScriptDb } from '../src/lib/prisma';
import {
    assertNoTeacherConflict,
    ensureInstancesDetailed,
    resolveMeetingLink,
} from '../src/lib/class-schedule';
import { expandWeekdayTokens, istParts } from '../src/lib/batch-schedule';

async function main() {
    const proxy = await getPlatformProxy<CloudflareEnv>();
    const client = new PrismaClient({ adapter: new PrismaD1(proxy.env.DB) });
    useScriptDb(proxy.env.DB, client);

    let batchId = '';
    let teacherId = '';

    try {
        const tag = crypto.randomUUID().slice(0, 8);
        const teacher = await client.user.create({
            data: {
                name: `Weekday Teacher ${tag}`,
                email: `weekday-teacher-${tag}@example.test`,
                role: 'TEACHER',
            },
        });
        teacherId = teacher.id;

        const batch = await client.classBatch.create({
            data: {
                name: `Weekday 8:30 PM ${tag}`,
                planType: 'EVERYDAY_YOGA',
                daysOfWeek: expandWeekdayTokens('Mon-Fri'),
                timeSlot: '08:30 PM',
                durationMin: 60,
                teacherId: teacher.id,
                meetingLink: 'https://meet.google.com/weekday-inherited',
                oneTime: false,
                active: true,
            },
        });
        batchId = batch.id;

        const now = new Date('2026-12-23T05:00:00.000Z');
        const gen1 = await ensureInstancesDetailed({ daysAhead: 6, batchId: batch.id, now });
        assert.equal(gen1.created, 5);
        assert.equal(gen1.totalInWindow, 5);

        const instances1 = await client.classInstance.findMany({
            where: { batchId: batch.id },
            include: { batch: { include: { teacher: { select: { name: true } } } } },
            orderBy: { date: 'asc' },
        });
        assert.equal(instances1.length, 5);
        for (const inst of instances1) {
            const wd = istParts(inst.date).weekday;
            assert.notEqual(wd, 'Sat');
            assert.notEqual(wd, 'Sun');
            assert.equal(inst.batch.teacher.name, teacher.name);
            assert.equal(resolveMeetingLink(inst), 'https://meet.google.com/weekday-inherited');
        }

        // Preserve cancelled + manual override; simulate partial missing row -> retry creates only the missing row
        await client.classInstance.update({
            where: { id: instances1[0].id },
            data: { status: 'Cancelled' },
        });
        await client.classInstance.update({
            where: { id: instances1[1].id },
            data: { meetingLink: 'https://meet.google.com/manual-override' },
        });
        await client.classInstance.delete({ where: { id: instances1[2].id } });

        const gen2 = await ensureInstancesDetailed({ daysAhead: 6, batchId: batch.id, now });
        assert.equal(gen2.created, 1, 'Retry must recreate only the missing slot');
        assert.equal(gen2.skippedExisting, 4, 'Existing + cancelled slots must be preserved');

        const instances2 = await client.classInstance.findMany({
            where: { batchId: batch.id },
            orderBy: { date: 'asc' },
        });
        assert.equal(instances2.length, 5);
        assert.equal(instances2[0].status, 'Cancelled', 'Cancelled occurrence must remain Cancelled');
        assert.equal(instances2[1].meetingLink, 'https://meet.google.com/manual-override', 'Manual link override must be preserved');

        // Conflict rule check with 12-hour AM/PM slot and weekday token
        const conflict = await assertNoTeacherConflict({
            teacherId: teacher.id,
            timeSlot: '08:45 PM',
            durationMin: 60,
            daysOfWeek: ['Wed'],
        });
        assert.ok(conflict && conflict.includes(batch.name), 'Overlapping Wed 8:45 PM must detect conflict against Mon-Fri 8:30 PM');

        console.log('PASS D1_RECURRING_BATCH_GENERATION_AND_RETRY');
    } finally {
        if (batchId) await client.classInstance.deleteMany({ where: { batchId } }).catch(() => {});
        if (batchId) await client.classBatch.deleteMany({ where: { id: batchId } }).catch(() => {});
        if (teacherId) await client.user.deleteMany({ where: { id: teacherId } }).catch(() => {});
        await client.$disconnect();
        useScriptDb(undefined);
        await proxy.dispose();
    }
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
