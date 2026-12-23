import test from 'node:test';
import assert from 'node:assert/strict';
import {
    describeOneTimeSaveError,
    formatIstBatchTimeSlot,
    parseOneTimeIstDate,
} from '../src/lib/one-time-class';

test('parseOneTimeIstDate interprets naive datetime-local in IST (+05:30)', () => {
    const parsed = parseOneTimeIstDate('2026-12-26T06:00');
    assert.ok(parsed);
    assert.equal(parsed.toISOString(), '2026-12-26T00:30:00.000Z');

    const withOffset = parseOneTimeIstDate('2026-12-26T06:00:00+05:30');
    assert.ok(withOffset);
    assert.equal(withOffset.toISOString(), '2026-12-26T00:30:00.000Z');

    assert.equal(parseOneTimeIstDate('2026-02-30T06:00'), null);
    assert.equal(parseOneTimeIstDate('not-a-date'), null);
});

test('formatIstBatchTimeSlot produces IST weekday and 12-hour time slot', () => {
    const utc = new Date('2026-12-26T00:30:00.000Z'); // Sat 06:00 AM IST
    assert.deepEqual(formatIstBatchTimeSlot(utc), {
        weekday: 'Sat',
        timeSlot: '06:00 AM',
    });

    const evening = new Date('2026-12-26T13:15:00.000Z'); // Sat 06:45 PM IST
    assert.deepEqual(formatIstBatchTimeSlot(evening), {
        weekday: 'Sat',
        timeSlot: '06:45 PM',
    });
});

test('describeOneTimeSaveError returns actionable errors', () => {
    const fk = describeOneTimeSaveError(new Error('FOREIGN KEY constraint failed'));
    assert.equal(fk.status, 400);
    assert.match(fk.message, /teacher/i);

    const uniq = describeOneTimeSaveError(new Error('UNIQUE constraint failed'));
    assert.equal(uniq.status, 409);
    assert.match(uniq.message, /already exists/i);

    const generic = describeOneTimeSaveError(new Error('D1 connection lost'));
    assert.equal(generic.status, 500);
    assert.match(generic.message, /no changes were kept/i);
});
