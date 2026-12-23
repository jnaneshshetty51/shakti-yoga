import test from 'node:test';
import assert from 'node:assert/strict';
import { expandWeekdayTokens, istParts } from '../src/lib/batch-schedule';
import { toMinutes, rangesOverlap } from '../src/lib/timeOverlap';
import { plannedDatesForBatch } from '../src/lib/class-schedule';

test('expandWeekdayTokens expands ranges and preserves single tokens', () => {
    assert.deepEqual(expandWeekdayTokens('Mon-Fri'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    assert.deepEqual(expandWeekdayTokens('Mon–Fri'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    assert.deepEqual(expandWeekdayTokens('Monday, Wednesday, Fri'), ['Mon', 'Wed', 'Fri']);
    assert.deepEqual(expandWeekdayTokens(['Mon-Wed', 'Fri']), ['Mon', 'Tue', 'Wed', 'Fri']);
});

test('toMinutes parses 12-hour AM/PM and 24-hour times without NaN', () => {
    assert.equal(toMinutes('08:30 PM'), 20 * 60 + 30);
    assert.equal(toMinutes('06:00 AM'), 6 * 60);
    assert.equal(toMinutes('18:30'), 18 * 60 + 30);
    assert.equal(rangesOverlap(toMinutes('08:30 PM'), toMinutes('08:30 PM') + 60, toMinutes('09:00 PM'), toMinutes('09:00 PM') + 60), true);
    assert.equal(rangesOverlap(toMinutes('08:30 PM'), toMinutes('08:30 PM') + 60, toMinutes('09:30 PM'), toMinutes('09:30 PM') + 60), false);
});

test('plannedDatesForBatch generates 1 per eligible IST weekday and 0 on weekends across 7 days', () => {
    const wedIstMorning = new Date('2026-12-23T02:00:00.000Z'); // 2026-12-23 07:30 IST (Wed)
    const dates = plannedDatesForBatch({
        daysOfWeek: ['Mon-Fri'],
        timeSlot: '08:30 PM',
        daysAhead: 6, // 7 IST calendar days: Dec 23..29
        now: wedIstMorning,
    });

    assert.equal(dates.length, 5);
    const weekdays = dates.map((d) => istParts(d).weekday);
    assert.deepEqual(weekdays, ['Wed', 'Thu', 'Fri', 'Mon', 'Tue']);
    for (const d of dates) {
        assert.equal(d.toISOString().endsWith('T15:00:00.000Z'), true, '8:30 PM IST must map to 15:00:00.000Z');
        assert.notEqual(istParts(d).weekday, 'Sat');
        assert.notEqual(istParts(d).weekday, 'Sun');
    }
});
