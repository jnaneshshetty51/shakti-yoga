import assert from "node:assert/strict";
import { test } from "node:test";
import { isDashboardClassOpen, nextDashboardClass, splitDashboardClasses } from "../src/lib/class-dashboard";
import type { ClassView, ClassesResponse } from "../src/types/class";

const monday: ClassView = {
    id: "monday", batchName: "Everyday Yoga", teacher: "Teacher", status: "Scheduled",
    startsAt: "2026-12-14T00:30:00.000Z", endsAt: "2026-12-14T01:25:00.000Z",
    joinOpensAt: "2026-12-14T00:15:00.000Z", joinClosesAt: "2026-12-14T01:40:00.000Z",
    joinable: false, attended: false,
};
const date = Date.parse(monday.joinOpensAt);
const feed: ClassesResponse = { today: [], upcoming: [monday], access: { ok: true } };

test("a feed loaded before opening still enables on Sunday across US time zones", () => {
    for (const zone of ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Pacific/Honolulu"]) {
        assert.equal(new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(date), "Sunday");
        assert.deepEqual(splitDashboardClasses(feed, date - 1, zone).today, [monday]);
        assert.equal(isDashboardClassOpen(monday, date - 1), false);
        assert.equal(isDashboardClassOpen(monday, date), true);
        assert.deepEqual(splitDashboardClasses(feed, date, zone).today, [monday]);
        assert.equal(nextDashboardClass(feed, date)?.id, "monday");
    }
});

test("an open class is visible even before midnight on the device", () => {
    const crossMidnight = { ...monday,
        startsAt: "2026-12-14T00:05:00.000Z", endsAt: "2026-12-14T01:00:00.000Z",
        joinOpensAt: "2026-12-13T23:50:00.000Z", joinClosesAt: "2026-12-14T01:15:00.000Z" };
    const crossFeed = { ...feed, upcoming: [crossMidnight] };
    assert.deepEqual(splitDashboardClasses(crossFeed, Date.parse(crossMidnight.joinOpensAt) - 1, "UTC").today, []);
    assert.deepEqual(splitDashboardClasses(crossFeed, Date.parse(crossMidnight.joinOpensAt), "UTC").today, [crossMidnight]);
});

test("elapsed, completed and cancelled classes cannot take the next-class slot", () => {
    const stale = { ...monday, id: "stale", startsAt: "2026-12-13T00:30:00Z",
        joinOpensAt: "2026-12-13T00:15:00Z", joinClosesAt: "2026-12-13T01:40:00Z", joinable: true };
    for (const status of ["Completed", "Cancelled"]) {
        assert.equal(isDashboardClassOpen({ ...monday, status }, date), false);
    }
    assert.equal(nextDashboardClass({ ...feed, today: [stale] }, date)?.id, "monday");
    assert.equal(isDashboardClassOpen(monday, Date.parse(monday.joinClosesAt) + 1), false);
});
