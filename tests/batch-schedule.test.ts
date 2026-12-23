import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildScheduleForIanaZone,
    buildTimesForBatch,
    checkoutHrefForBatch,
    inferTimeZoneFromIana,
    normalizeTimeZoneKey,
} from '../src/lib/batch-schedule';
import { evaluateBatchForPlan, type BatchRecord } from '../src/lib/batches';

test('Monday 6:00 AM IST displays on Sunday evening in New York (EST winter)', () => {
    const winterRef = new Date('2026-12-21T00:00:00.000Z');
    const result = buildTimesForBatch('06:00 AM', 60, ['Mon'], winterRef);

    assert.equal(result.schedule.IST.daysLabel, 'Mon');
    assert.equal(result.schedule.IST.time, '6:00 AM – 7:00 AM');
    assert.equal(result.schedule.IST.tzShort, 'IST');
    assert.equal(result.schedule.EST.daysLabel, 'Sun');
    assert.equal(result.schedule.EST.time, '7:30 PM – 8:30 PM (prev eve)');
    assert.equal(result.schedule.EST.tzShort, 'EST');
});

test('December 22 6:00 AM IST displays distinct London, Paris, Sydney, Brisbane, and New York times', () => {
    const decRef = new Date('2026-12-22T00:00:00.000Z');
    const result = buildTimesForBatch('06:00 AM', 60, ['Mon-Fri'], decRef);

    assert.equal(result.schedule.LONDON.time, '12:30 AM – 1:30 AM');
    assert.equal(result.schedule.LONDON.tzShort, 'GMT');
    assert.equal(result.schedule.LONDON.tzLong, 'Greenwich Mean Time');
    assert.equal(result.schedule.LONDON.daysLabel, 'Mon–Fri');

    assert.equal(result.schedule.EUROPE.time, '1:30 AM – 2:30 AM');
    assert.equal(result.schedule.EUROPE.tzShort, 'CET');
    assert.equal(result.schedule.EUROPE.tzLong, 'Central European Standard Time');
    assert.equal(result.schedule.EUROPE.daysLabel, 'Mon–Fri');

    assert.equal(result.schedule.SYDNEY.time, '11:30 AM – 12:30 PM');
    assert.equal(result.schedule.SYDNEY.tzShort, 'AEDT');
    assert.equal(result.schedule.SYDNEY.tzLong, 'Australian Eastern Daylight Time');
    assert.equal(result.schedule.SYDNEY.daysLabel, 'Mon–Fri');

    assert.equal(result.schedule.BRISBANE.time, '10:30 AM – 11:30 AM');
    assert.equal(result.schedule.BRISBANE.tzShort, 'AEST');
    assert.equal(result.schedule.BRISBANE.tzLong, 'Australian Eastern Standard Time');
    assert.equal(result.schedule.BRISBANE.daysLabel, 'Mon–Fri');

    assert.equal(result.schedule.EST.daysLabel, 'Sun–Thu');
    assert.equal(result.schedule.EST.time, '7:30 PM – 8:30 PM (prev eve)');
    assert.equal(result.schedule.EST.tzShort, 'EST');
});

test('July 6 6:00 AM IST handles northern summer DST (BST/CEST/EDT) and Australian winter (AEST)', () => {
    const summerRef = new Date('2026-07-06T00:00:00.000Z');
    const result = buildTimesForBatch('06:00 AM', 60, ['Mon-Fri'], summerRef);

    assert.equal(result.schedule.IST.daysLabel, 'Mon–Fri');

    assert.equal(result.schedule.LONDON.time, '1:30 AM – 2:30 AM');
    assert.equal(result.schedule.LONDON.tzShort, 'BST');
    assert.equal(result.schedule.LONDON.tzLong, 'British Summer Time');
    assert.equal(result.schedule.LONDON.daysLabel, 'Mon–Fri');

    assert.equal(result.schedule.EUROPE.time, '2:30 AM – 3:30 AM');
    assert.equal(result.schedule.EUROPE.tzShort, 'CEST');
    assert.equal(result.schedule.EUROPE.tzLong, 'Central European Summer Time');
    assert.equal(result.schedule.EUROPE.daysLabel, 'Mon–Fri');

    assert.equal(result.schedule.SYDNEY.time, '10:30 AM – 11:30 AM');
    assert.equal(result.schedule.SYDNEY.tzShort, 'AEST');
    assert.equal(result.schedule.BRISBANE.time, '10:30 AM – 11:30 AM');
    assert.equal(result.schedule.BRISBANE.tzShort, 'AEST');

    assert.equal(result.schedule.EST.daysLabel, 'Sun–Thu');
    assert.equal(result.schedule.EST.time, '8:30 PM – 9:30 PM (prev eve)');
    assert.equal(result.schedule.EST.tzShort, 'EDT');
});

test('Midnight and next-day rollovers shift weekdays accurately (8:30 PM IST & 5:00 AM IST)', () => {
    const decRef = new Date('2026-12-22T00:00:00.000Z');
    // 8:30 PM IST Mon–Fri -> 2:00 AM AEDT Tue–Sat in Sydney, 1:00 AM AEST Tue–Sat in Brisbane, 3:00 PM GMT Mon–Fri in London
    const evening = buildTimesForBatch('08:30 PM', 60, ['Mon-Fri'], decRef);
    assert.equal(evening.schedule.LONDON.time, '3:00 PM – 4:00 PM');
    assert.equal(evening.schedule.LONDON.daysLabel, 'Mon–Fri');
    assert.equal(evening.schedule.EUROPE.time, '4:00 PM – 5:00 PM');
    assert.equal(evening.schedule.SYDNEY.time, '2:00 AM – 3:00 AM (next day)');
    assert.equal(evening.schedule.SYDNEY.daysLabel, 'Tue–Sat');
    assert.equal(evening.schedule.BRISBANE.time, '1:00 AM – 2:00 AM (next day)');
    assert.equal(evening.schedule.BRISBANE.daysLabel, 'Tue–Sat');

    // 5:00 AM IST Mon -> crosses midnight in London (11:30 PM Sun – 12:30 AM Mon)
    const early = buildTimesForBatch('05:00 AM', 60, ['Mon'], decRef);
    assert.equal(early.schedule.LONDON.daysLabel, 'Sun');
    assert.equal(early.schedule.LONDON.time, '11:30 PM – 12:30 AM (prev eve · ends next day)');

    // Custom IANA zone (Chicago CST vs CDT) works dynamically
    const chicagoDec = buildScheduleForIanaZone('06:00 AM', 60, ['Mon-Fri'], 'America/Chicago', decRef);
    assert.equal(chicagoDec.daysLabel, 'Sun–Thu');
    assert.equal(chicagoDec.time, '6:30 PM – 7:30 PM (prev eve)');
    assert.equal(chicagoDec.tzShort, 'CST');
});

test('checkoutHrefForBatch and inferTimeZoneFromIana distinguish Brisbane vs Sydney and London vs Paris', () => {
    assert.equal(
        checkoutHrefForBatch('batch_6am', 'EVERYDAY_YOGA', 'EST'),
        '/checkout?plan=everyday&batch=batch_6am&tz=EST',
    );
    assert.equal(
        checkoutHrefForBatch('batch_family', 'FAMILY', 'BRISBANE'),
        '/checkout?plan=family&batch=batch_family&tz=BRISBANE',
    );
    assert.equal(inferTimeZoneFromIana('America/New_York'), 'EST');
    assert.equal(inferTimeZoneFromIana('Asia/Kolkata'), 'IST');
    assert.equal(inferTimeZoneFromIana('Europe/London'), 'LONDON');
    assert.equal(inferTimeZoneFromIana('Europe/Berlin'), 'EUROPE');
    assert.equal(inferTimeZoneFromIana('Europe/Paris'), 'EUROPE');
    assert.equal(inferTimeZoneFromIana('Australia/Brisbane'), 'BRISBANE');
    assert.equal(inferTimeZoneFromIana('Australia/Sydney'), 'SYDNEY');
    assert.equal(inferTimeZoneFromIana('Australia/Melbourne'), 'SYDNEY');
    assert.equal(normalizeTimeZoneKey('GMT'), 'LONDON');
    assert.equal(normalizeTimeZoneKey('AEST'), 'SYDNEY');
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
