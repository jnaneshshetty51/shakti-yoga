import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildTimesForBatch,
    checkoutHrefForBatch,
    inferTimeZoneFromIana,
} from '../src/lib/batch-schedule';
import { evaluateBatchForPlan, type BatchRecord } from '../src/lib/batches';

test('Monday 6:00 AM IST displays on Sunday evening in New York (EST winter)', () => {
    const winterRef = new Date('2026-12-21T00:00:00.000Z');
    const result = buildTimesForBatch('06:00 AM', 60, ['Mon'], winterRef);

    assert.equal(result.schedule.IST.daysLabel, 'Mon');
    assert.equal(result.schedule.IST.time, '6:00 AM – 7:00 AM');
    assert.equal(result.schedule.EST.daysLabel, 'Sun');
    assert.equal(result.schedule.EST.time, '7:30 PM – 8:30 PM (prev eve)');
});

test('Monday-Friday 6:00 AM IST displays Sunday-Thursday evening in New York (EDT summer)', () => {
    const summerRef = new Date('2026-07-06T00:00:00.000Z');
    const result = buildTimesForBatch('06:00 AM', 60, ['Mon-Fri'], summerRef);

    assert.equal(result.schedule.IST.daysLabel, 'Mon–Fri');
    assert.equal(result.schedule.EST.daysLabel, 'Sun–Thu');
    assert.equal(result.schedule.EST.time, '8:30 PM – 9:30 PM (prev eve)');
});

test('checkoutHrefForBatch preserves batch id, plan, and timezone', () => {
    assert.equal(
        checkoutHrefForBatch('batch_6am', 'EVERYDAY_YOGA', 'EST'),
        '/checkout?plan=everyday&batch=batch_6am&tz=EST',
    );
    assert.equal(
        checkoutHrefForBatch('batch_family', 'FAMILY', 'IST'),
        '/checkout?plan=family&batch=batch_family&tz=IST',
    );
    assert.equal(inferTimeZoneFromIana('America/New_York'), 'EST');
    assert.equal(inferTimeZoneFromIana('Asia/Kolkata'), 'IST');
});

test('evaluateBatchForPlan validates active, recurring, and plan-compatible batches', () => {
    const base: BatchRecord = {
        id: 'b1',
        name: 'Morning Hatha 6 AM',
        planType: 'EVERYDAY_YOGA',
        daysOfWeek: ['Mon', 'Wed', 'Fri'],
        timeSlot: '06:00 AM',
        durationMin: 60,
        active: true,
        oneTime: false,
        teacher: { name: 'Acharya Asha' },
    };

    const ok = evaluateBatchForPlan(base, 'everyday', new Date('2026-12-21T00:00:00.000Z'));
    assert.equal(ok.ok, true);
    if (ok.ok) {
        assert.equal(ok.batch.teacherName, 'Acharya Asha');
        assert.equal(ok.batch.schedule.EST.daysLabel, 'Sun, Tue, Thu');
    }

    const inactive = evaluateBatchForPlan({ ...base, active: false }, 'everyday');
    assert.equal(inactive.ok, false);
    if (!inactive.ok) assert.match(inactive.reason, /no longer active/i);

    const oneTime = evaluateBatchForPlan({ ...base, oneTime: true }, 'everyday');
    assert.equal(oneTime.ok, false);

    const missing = evaluateBatchForPlan(null, 'everyday');
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.status, 404);

    const therapy = evaluateBatchForPlan(base, 'therapy');
    assert.equal(therapy.ok, false);
    if (!therapy.ok) assert.match(therapy.reason, /1:1/);

    const trialBatch = evaluateBatchForPlan({ ...base, planType: 'TRIAL' }, 'everyday');
    assert.equal(trialBatch.ok, false);
    if (!trialBatch.ok) assert.match(trialBatch.reason, /not available/i);
});
