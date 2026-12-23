import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
    MEMBERSHIP_POLICY_RULES,
    MEMBERSHIP_TERMS_VERSION,
} from "../src/lib/membership-terms";
import { CLIENT_FAQS } from "../src/lib/client-faq";

const root = process.cwd();
const termsSrc = fs.readFileSync(path.join(root, "src/app/terms/page.tsx"), "utf8");
const refundSrc = fs.readFileSync(path.join(root, "src/app/refund-policy/page.tsx"), "utf8");
const checkoutSrc = fs.readFileSync(path.join(root, "src/app/checkout/page.tsx"), "utf8");

test("Terms and Refund Policy share explicit version date without new Date() or stale promises", () => {
    assert.ok(MEMBERSHIP_TERMS_VERSION.length > 4);
    assert.equal(termsSrc.includes("new Date()"), false, "Terms must use explicit version date instead of new Date()");
    assert.ok(termsSrc.includes("MEMBERSHIP_TERMS_VERSION"));
    assert.ok(refundSrc.includes("MEMBERSHIP_TERMS_VERSION"));

    for (const forbidden of [
        "Pro-rated refund",
        "within 7 days",
        "All prices are listed in Indian Rupees",
        "5:00 AM IST",
        "₹2,000/month",
        "₹5,000/month",
    ]) {
        assert.equal(termsSrc.includes(forbidden), false, `Terms still contains stale copy: ${forbidden}`);
        assert.equal(refundSrc.includes(forbidden), false, `Refund policy still contains stale copy: ${forbidden}`);
    }

    assert.ok(termsSrc.includes("CURRENCY_AND_PAYMENT_TERMS"));
    assert.ok(termsSrc.includes("BATCH_TIMING_TERMS"));
    assert.ok(termsSrc.includes("MEMBERSHIP_POLICY_RULES"));
    assert.ok(refundSrc.includes("MEMBERSHIP_POLICY_RULES"));
    assert.ok(checkoutSrc.includes("MEMBERSHIP_POLICY_RULES.checkoutSummary"));
    assert.ok(checkoutSrc.includes("/refund-policy"));
});

test("Client FAQ reflects no-refund / no-rollover rules and 24-hour vs teacher-cancelled distinctions", () => {
    const cancelFaq = CLIENT_FAQS.find((f) => f.id === "cancel-plan");
    const refundFaq = CLIENT_FAQS.find((f) => f.id === "refund");
    const lateFaq = CLIENT_FAQS.find((f) => f.id === "late-or-cancelled");
    const therapyChangeFaq = CLIENT_FAQS.find((f) => f.id === "therapy-change");

    assert.ok(cancelFaq && refundFaq && lateFaq && therapyChangeFaq);
    assert.match(cancelFaq.steps.join(" "), /non-refundable/i);
    assert.match(refundFaq.steps.join(" "), /non-refundable/i);
    assert.match(refundFaq.steps.join(" "), /do not roll over/i);
    assert.match(lateFaq.steps.join(" "), /teacher/i);
    assert.match(therapyChangeFaq.steps.join(" "), /24 hours/i);
    assert.match(MEMBERSHIP_POLICY_RULES.unusedCreditsAndRollover, /no credit rollover/i);
});
