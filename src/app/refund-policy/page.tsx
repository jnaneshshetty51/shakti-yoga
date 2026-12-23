import type { Metadata } from "next";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import {
    CURRENCY_AND_PAYMENT_TERMS,
    MEMBERSHIP_POLICY_RULES,
    MEMBERSHIP_TERMS_VERSION,
} from "@/lib/membership-terms";

export const metadata: Metadata = {
    title: "Cancellation & Refund Policy",
    description: "Clear terms for subscription renewals, non-refundable billing cycles, unused credits, missed sessions, and teacher cancellations at Shakti Yoga.",
    alternates: { canonical: "/refund-policy" },
};

export default function RefundPolicyPage() {
    return (
        <main>
            <PageHeader
                title="Cancellation & Refund Policy"
                subtitle="Clear, consistent rules for future renewals, billing cycles, unused credits, and teacher cancellations."
            />

            <div className="max-w-3xl mx-auto px-4 sm:px-8 py-12 sm:py-16 prose prose-lg prose-headings:font-serif prose-headings:text-primary prose-a:text-secondary">
                <p className="text-sm text-text/50">Last updated: {MEMBERSHIP_TERMS_VERSION}</p>

                <h2>Free trial class</h2>
                <p>{MEMBERSHIP_POLICY_RULES.freeTrial}</p>

                <h2>Cancellation of future renewals</h2>
                <p>{MEMBERSHIP_POLICY_RULES.cancellationOfRenewal}</p>

                <h2>Refund eligibility across all paid plans</h2>
                <ul>
                    <li><strong>Everyday Yoga &amp; Starter (Monthly):</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.monthlyAndStarter}</li>
                    <li><strong>Family Plan (Monthly &amp; Annual):</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.family}</li>
                    <li><strong>Annual Plans (Everyday Yoga &amp; Yoga Therapy Annual):</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.annual}</li>
                    <li><strong>1:1 Yoga Therapy Plans (Monthly &amp; Annual):</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.therapy}</li>
                </ul>

                <h2>Unused credits &amp; cycle allowances</h2>
                <p>{MEMBERSHIP_POLICY_RULES.unusedCreditsAndRollover}</p>

                <h2>Missed sessions &amp; 24-hour notice</h2>
                <p>{MEMBERSHIP_POLICY_RULES.missedAndLateSessions}</p>

                <h2>Teacher-cancelled classes</h2>
                <p>{MEMBERSHIP_POLICY_RULES.teacherCancelledClasses}</p>

                <h2>Currencies &amp; billing errors</h2>
                <ul>
                    <li>{CURRENCY_AND_PAYMENT_TERMS[0]}</li>
                    <li>{MEMBERSHIP_POLICY_RULES.refundEligibility.billingErrors}</li>
                </ul>
                <p>
                    For approved technical or duplicate-charge refunds, funds are returned to the original payment method within 5–7 working days via Razorpay. See also our{" "}
                    <Link href="/terms">Terms of Service</Link>.
                </p>

                <h2>Chargebacks</h2>
                <p>
                    Please contact us first at{" "}
                    <a href="mailto:contactus@shaktiyoga.in">contactus@shaktiyoga.in</a> — we resolve billing questions directly and quickly. Raising a chargeback without contacting us may result in the account being suspended pending resolution.
                </p>
            </div>
        </main>
    );
}
