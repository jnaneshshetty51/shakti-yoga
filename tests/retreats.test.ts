import test from "node:test";
import assert from "node:assert/strict";
import {
    RETREAT_WAITLIST_COPY,
    findValidRishikeshCohortForBooking,
    formatCohortDateRange,
    isConfirmedFutureCohort,
    resolveRetreatsOverview,
    type RetreatCohortSource,
} from "../src/lib/retreats-shared";

const NOW = new Date("2026-12-23T05:00:00.000Z");

test("undated cohorts return Next dates to be announced and disable reservations everywhere", () => {
    const overview = resolveRetreatsOverview([], NOW);

    assert.equal(overview.flagships.rishikesh.state, "undated");
    assert.equal(overview.flagships.rishikesh.canReserve, false);
    assert.equal(overview.flagships.rishikesh.ctaMode, "waitlist");
    assert.equal(overview.flagships.rishikesh.dateLabel, RETREAT_WAITLIST_COPY);
    assert.equal(overview.flagships.rishikesh.seasonEyebrow, RETREAT_WAITLIST_COPY);
    assert.equal(overview.flagships.rishikesh.confirmedCohorts.length, 0);

    assert.equal(overview.flagships.udupi.state, "undated");
    assert.equal(overview.flagships.udupi.canReserve, false);
    assert.equal(overview.flagships.udupi.dateLabel, RETREAT_WAITLIST_COPY);

    assert.equal(overview.homepage.hasConfirmedFuture, false);
    assert.equal(overview.homepage.state, "undated");
    assert.equal(overview.homepage.dateSummary, RETREAT_WAITLIST_COPY);
    assert.match(overview.homepage.footerMeta, /Next dates to be announced/);
    assert.match(overview.homepage.footerCtaLabel, /Waitlist/i);
});

test("past cohorts do not advertise expired dates or allow reservations", () => {
    const pastRetreats: RetreatCohortSource[] = [
        {
            id: "r-oct-2026",
            kind: "RETREAT",
            name: "Rishikesh Himalayan Sadhana Retreat",
            location: "Rishikesh, Uttarakhand, India",
            startDate: "2026-10-11T00:00:00.000Z",
            endDate: "2026-10-17T00:00:00.000Z",
            capacity: 14,
            price: 75000,
            currency: "INR",
            status: "PUBLISHED",
        },
        {
            id: "u-dec-2026",
            kind: "RETREAT",
            name: "Udupi Prana & Spine Restoration Retreat",
            location: "Doddangudde Sanctuary, Udupi, Karnataka",
            startDate: "2026-12-10T00:00:00.000Z",
            endDate: "2026-12-16T00:00:00.000Z",
            capacity: 12,
            price: 45000,
            currency: "INR",
            status: "PUBLISHED",
        },
    ];

    const overview = resolveRetreatsOverview(pastRetreats, NOW);

    assert.equal(overview.flagships.rishikesh.state, "past");
    assert.equal(overview.flagships.rishikesh.canReserve, false);
    assert.equal(overview.flagships.rishikesh.ctaMode, "waitlist");
    assert.equal(overview.flagships.rishikesh.dateLabel, RETREAT_WAITLIST_COPY);
    assert.equal(overview.flagships.rishikesh.confirmedCohorts.length, 0);

    assert.equal(overview.flagships.udupi.state, "past");
    assert.equal(overview.flagships.udupi.canReserve, false);
    assert.equal(overview.flagships.udupi.dateLabel, RETREAT_WAITLIST_COPY);

    assert.equal(overview.homepage.hasConfirmedFuture, false);
    assert.equal(overview.homepage.state, "past");
    assert.doesNotMatch(overview.homepage.footerMeta, /Oct|2026/);
    assert.match(overview.homepage.footerMeta, /Next dates to be announced/);
});

test("confirmed future cohorts match exact date strings across homepage, listing, and detail", () => {
    const futureAndPastRetreats: RetreatCohortSource[] = [
        {
            id: "r-past",
            kind: "RETREAT",
            name: "Rishikesh Himalayan Sadhana Retreat",
            location: "Rishikesh, India",
            startDate: "2026-10-11T00:00:00.000Z",
            endDate: "2026-10-17T00:00:00.000Z",
            status: "PUBLISHED",
        },
        {
            id: "r-draft-future",
            kind: "RETREAT",
            name: "Rishikesh Himalayan Sadhana Retreat",
            location: "Rishikesh, India",
            startDate: "2027-02-01T00:00:00.000Z",
            endDate: "2027-02-07T00:00:00.000Z",
            status: "DRAFT",
        },
        {
            id: "r-mar-2027",
            kind: "RETREAT",
            name: "Rishikesh Himalayan Sadhana Retreat",
            location: "Rishikesh, India",
            startDate: "2027-03-15T00:00:00.000Z",
            endDate: "2027-03-21T00:00:00.000Z",
            capacity: 14,
            price: 95000,
            currency: "INR",
            status: "PUBLISHED",
        },
    ];

    const overview = resolveRetreatsOverview(futureAndPastRetreats, NOW);
    const expectedDates = formatCohortDateRange("2027-03-15T00:00:00.000Z", "2027-03-21T00:00:00.000Z");

    assert.equal(overview.flagships.rishikesh.state, "confirmed_future");
    assert.equal(overview.flagships.rishikesh.canReserve, true);
    assert.equal(overview.flagships.rishikesh.ctaMode, "reserve");
    assert.equal(overview.flagships.rishikesh.dateLabel, expectedDates);
    assert.equal(overview.flagships.rishikesh.seasonEyebrow, `Upcoming Cohort · ${expectedDates}`);
    assert.equal(overview.flagships.rishikesh.confirmedCohorts.length, 1);
    assert.equal(overview.flagships.rishikesh.confirmedCohorts[0].id, "r-mar-2027");
    assert.equal(overview.flagships.rishikesh.confirmedCohorts[0].label, expectedDates);

    assert.equal(overview.homepage.hasConfirmedFuture, true);
    assert.equal(overview.homepage.dateSummary, expectedDates);
    assert.ok(overview.homepage.footerMeta.includes(expectedDates));
    assert.equal(overview.flagships.udupi.state, "undated");
    assert.equal(overview.flagships.udupi.canReserve, false);
});

test("booking validation rejects past or unconfirmed cohorts and accepts confirmed future cohorts", () => {
    const cohorts: RetreatCohortSource[] = [
        {
            id: "r-mar-2027",
            kind: "RETREAT",
            name: "Rishikesh Himalayan Sadhana Retreat",
            location: "Rishikesh, India",
            startDate: "2027-03-15T00:00:00.000Z",
            endDate: "2027-03-21T00:00:00.000Z",
            status: "PUBLISHED",
        },
    ];
    const overview = resolveRetreatsOverview(cohorts, NOW);
    const valid = findValidRishikeshCohortForBooking(
        overview.flagships.rishikesh.confirmedCohorts,
        "r-mar-2027",
        null,
    );
    assert.equal(valid?.id, "r-mar-2027");

    const invalidPast = findValidRishikeshCohortForBooking(
        overview.flagships.rishikesh.confirmedCohorts,
        "r-oct-2026",
        "October 11 – October 17, 2026",
    );
    assert.equal(invalidPast, null);

    assert.equal(
        isConfirmedFutureCohort(
            { status: "PUBLISHED", startDate: "2026-12-23T04:00:00.000Z", endDate: "2026-12-29T00:00:00.000Z" },
            NOW,
        ),
        false,
    );
});
