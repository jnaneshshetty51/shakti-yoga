import test from "node:test";
import assert from "node:assert/strict";
import {
    THERAPY_ASSESSMENT_PATH,
    THERAPY_CONSULTATION_GATE_PATH,
    THERAPY_CONSULTATION_PATH,
    buildAssessmentHref,
    buildConsultationGateHref,
    formatConsultationSlotTimes,
    getAuthDestinationBanner,
} from "../src/lib/therapy-journey";

test("consultation and assessment routes preserve intent across login and signup", () => {
    assert.equal(buildAssessmentHref(), THERAPY_ASSESSMENT_PATH);
    assert.equal(buildConsultationGateHref(false), THERAPY_CONSULTATION_GATE_PATH);
    assert.equal(buildConsultationGateHref(true), THERAPY_CONSULTATION_PATH);

    const assessBanner = getAuthDestinationBanner(THERAPY_ASSESSMENT_PATH);
    assert.ok(assessBanner);
    assert.match(assessBanner.title, /Assessment/);
    assert.match(assessBanner.detail, /No payment/i);

    const consultBanner = getAuthDestinationBanner(THERAPY_CONSULTATION_PATH);
    assert.ok(consultBanner);
    assert.match(consultBanner.title, /15-Minute Consultation/);
    assert.match(consultBanner.detail, /free account/i);

    assert.equal(getAuthDestinationBanner("/dashboard"), null);
});

test("IST consultation slot renders clear US Eastern local equivalent alongside IST", () => {
    const winter = formatConsultationSlotTimes("2026-12-24", "08:00 AM - 08:45 AM", "America/New_York");
    assert.equal(winter.istLabel, "08:00 AM IST");
    assert.ok(winter.localLabel);
    assert.match(winter.localLabel, /Wed, Dec 23/);
    assert.match(winter.localLabel, /9:30 PM EST/);

    const istVisitor = formatConsultationSlotTimes("2026-12-24", "08:00 AM - 08:45 AM", "Asia/Kolkata");
    assert.equal(istVisitor.istLabel, "08:00 AM IST");
    assert.equal(istVisitor.localLabel, null);
});
