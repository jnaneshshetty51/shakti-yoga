import assert from 'node:assert/strict';
import { withScriptDb } from './lib/db';
import { prisma } from '../src/lib/prisma';
import { settleAssignedBatchCredits } from '../src/lib/assigned-batch-credits';
import { applyAttendance, getSessionBalance, grantCycleCredits, adminAdjustCredits } from '../src/lib/sessionCredits';
import { PLANS } from '../src/lib/pricing';

withScriptDb(async () => {
    const key = 'assigned_batch_credits_started_at';
    const n = Date.now();
    const at = (minutes: number) => new Date(n + minutes * 60_000);
    const tag = crypto.randomUUID();
    await prisma.setting.deleteMany({ where: { key } });
    const teacher = await prisma.user.create({ data: { name: 'Test teacher', role: 'TEACHER', email: `${tag}-t@example.test` } });
    const newBatch = (name: string) => prisma.classBatch.create({ data: {
        name, teacherId: teacher.id, planType: 'EVERYDAY_YOGA', timeSlot: '07:30', durationMin: 55,
    } });
    const [batch, other] = await Promise.all([newBatch('Assigned practice'), newBatch('Other practice')]);
    const member = async (suffix: string, planKey: 'family' | 'everyday' | 'everyday_annual', assigned = true) => {
        const user = await prisma.user.create({ data: {
            name: suffix, email: `${tag}-${suffix}@example.test`, role: 'MEMBER_EVERYDAY',
        } });
        await prisma.subscription.create({ data: {
            userId: user.id, planType: planKey === 'family' ? 'FAMILY' : 'EVERYDAY_YOGA', planKey,
            currentBatchId: assigned ? batch.id : null, amount: 1, currentCycleStart: at(-60), renewalDate: at(500),
        } });
        await grantCycleCredits(user.id, PLANS[planKey], at(-60));
        return user;
    };
    const present = await member('present', 'everyday');
    const absent = await member('marked-absent', 'family');
    const noShow = await member('never-joined', 'family');
    const unassigned = await member('unassigned', 'everyday', false);
    const annual = await member('annual', 'everyday_annual');
    const exhausted = await member('zero-balance', 'everyday');
    await adminAdjustCredits(exhausted.id, -20, 'Test use', teacher.id);
    const instance = (minute: number, batchId = batch.id, status = 'Scheduled', openAccess = false) =>
        prisma.classInstance.create({ data: { batchId, date: at(minute), status, openAccess } });
    const past = await instance(-59);
    const billable = await instance(2);
    const alternative = await instance(3, other.id);
    await instance(4, batch.id, 'Cancelled');
    await instance(5, batch.id, 'Scheduled', true);
    const future = await instance(150);

    assert.equal((await settleAssignedBatchCredits(at(1))).debited, 0);
    const decide = (classId: string, userId: string, status: 'PRESENT' | 'ABSENT') =>
        applyAttendance(classId, [{ userId, status }], teacher.id);
    await decide(billable.id, present.id, 'PRESENT');
    await decide(billable.id, absent.id, 'ABSENT');
    await decide(alternative.id, present.id, 'PRESENT');
    await decide(alternative.id, unassigned.id, 'PRESENT');
    assert.equal((await getSessionBalance(present.id))?.remaining, 20);
    assert.equal((await getSessionBalance(unassigned.id))?.remaining, 19);
    assert.equal((await settleAssignedBatchCredits(at(56))).debited, 0, 'not until class ends');
    assert.equal((await settleAssignedBatchCredits(at(100))).debited, 3);

    const assertRemaining = async (userId: string, remaining: number) =>
        assert.equal((await getSessionBalance(userId))?.remaining, remaining);
    for (const u of [present, absent, noShow]) await assertRemaining(u.id, 19);
    await assertRemaining(exhausted.id, 0);
    assert.equal(await getSessionBalance(annual.id), null);
    assert.equal(await prisma.sessionCreditEntry.count({ where: { assignedClassInstanceId: { in: [past.id, future.id] } } }), 0);
    await decide(billable.id, present.id, 'ABSENT');
    await decide(billable.id, absent.id, 'PRESENT');
    await decide(billable.id, noShow.id, 'PRESENT');
    assert.equal((await settleAssignedBatchCredits(at(100))).debited, 0, 'retry is idempotent');
    for (const u of [present, absent, noShow]) await assertRemaining(u.id, 19);

    // Simulate a class from before a reassignment/renewal that the cron did not
    // process until afterwards. Shift only synthetic test history to the boundary.
    const changed = await member('renewed-and-switched', 'everyday');
    await prisma.subscription.update({ where: { userId: changed.id }, data: {
        currentBatchId: other.id, currentCycleStart: at(130), renewalDate: at(500),
    } });
    await prisma.assignedBatchCreditWindow.updateMany({ where: { userId: changed.id, batchId: batch.id },
        data: { effectiveUntil: at(130) } });
    await prisma.assignedBatchCreditWindow.updateMany({ where: { userId: changed.id, batchId: other.id },
        data: { effectiveFrom: at(130) } });
    await grantCycleCredits(changed.id, PLANS.everyday, at(130));
    const priorCycleClass = await instance(120);
    const currentCycleClass = await instance(145, other.id);
    await settleAssignedBatchCredits(at(230));
    assert.equal((await prisma.sessionCreditEntry.findFirst({ where: { userId: changed.id, assignedClassInstanceId: priorCycleClass.id } }))
        ?.cycleStart.getTime(), at(-60).getTime());
    assert.equal((await prisma.sessionCreditEntry.findFirst({ where: { userId: changed.id, assignedClassInstanceId: currentCycleClass.id } }))
        ?.cycleStart.getTime(), at(130).getTime());
    await assertRemaining(changed.id, 19);
    console.log('PASS: assigned/no-show/present/absent, no duplicate charge, cancelled/open/uncapped/zero-balance exclusions, no backfill, and renewal/reassignment.');
}).catch(error => { console.error(error); process.exitCode = 1; });
