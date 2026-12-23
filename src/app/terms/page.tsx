import Link from "next/link";
import {
    BATCH_TIMING_TERMS,
    CURRENCY_AND_PAYMENT_TERMS,
    MEMBERSHIP_POLICY_RULES,
    MEMBERSHIP_TERMS_VERSION,
} from "@/lib/membership-terms";

export default function TermsPage() {
    return (
        <main className="min-h-screen bg-background py-16 px-6 md:px-16">
            <div className="max-w-4xl mx-auto">
                <h1 className="font-serif text-4xl md:text-5xl font-bold text-primary mb-8">
                    Terms of Service
                </h1>

                <div className="prose prose-lg max-w-none space-y-8 text-text">
                    <section>
                        <p className="text-sm text-gray-600 mb-8">
                            Last Updated: {MEMBERSHIP_TERMS_VERSION}
                        </p>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">1. Acceptance of Terms</h2>
                        <p className="leading-relaxed mb-4">
                            By accessing and using Shakti Yoga Kendra&apos;s services, you accept and agree to be bound by the terms and provisions of this agreement. If you do not agree to these terms, please do not use our services.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">2. Services Provided</h2>
                        <p className="leading-relaxed mb-4">
                            Shakti Yoga Kendra provides live online yoga classes, personalized 1:1 yoga therapy sessions, and related wellness services via video conferencing platforms, along with access to guided practice recordings where included in your plan.
                        </p>
                        <ul className="list-disc pl-6 space-y-2">
                            <li>Everyday Yoga Group Classes &amp; Family Plans</li>
                            <li>Personalized 1:1 Yoga Therapy Sessions</li>
                            <li>Free Trial Class (1 live group session, no payment required)</li>
                            <li>Guided Practice Library &amp; Community Support</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">3. Registration and Account</h2>
                        <p className="leading-relaxed mb-4">
                            To access our services, you must create an account and provide accurate, complete information. You are responsible for maintaining the confidentiality of your account credentials and for all activities that occur under your account.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">4. Pricing &amp; Payment Terms</h2>
                        <p className="leading-relaxed mb-4">
                            Payment for paid plans must be made in advance through our supported payment methods at checkout.
                        </p>
                        <ul className="list-disc pl-6 space-y-2">
                            {CURRENCY_AND_PAYMENT_TERMS.map((item) => (
                                <li key={item}>{item}</li>
                            ))}
                        </ul>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">5. Cancellation, Refund &amp; Session Credit Policy</h2>
                        <p className="leading-relaxed mb-4">
                            Our full <Link href="/refund-policy" className="text-secondary underline">Cancellation &amp; Refund Policy</Link> is incorporated into these Terms:
                        </p>
                        <ul className="list-disc pl-6 space-y-2">
                            <li><strong>Cancelling future renewals:</strong> {MEMBERSHIP_POLICY_RULES.cancellationOfRenewal}</li>
                            <li><strong>Monthly plans (Everyday Yoga &amp; Starter):</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.monthlyAndStarter}</li>
                            <li><strong>Family plans (Monthly &amp; Annual):</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.family}</li>
                            <li><strong>Annual plans (Everyday &amp; 1:1 Therapy):</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.annual}</li>
                            <li><strong>1:1 Yoga Therapy plans:</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.therapy}</li>
                            <li><strong>Unused credits &amp; cycle allowances:</strong> {MEMBERSHIP_POLICY_RULES.unusedCreditsAndRollover}</li>
                            <li><strong>Missed sessions &amp; 24-hour notice:</strong> {MEMBERSHIP_POLICY_RULES.missedAndLateSessions}</li>
                            <li><strong>Teacher-cancelled classes:</strong> {MEMBERSHIP_POLICY_RULES.teacherCancelledClasses}</li>
                            <li><strong>Duplicate or erroneous charges:</strong> {MEMBERSHIP_POLICY_RULES.refundEligibility.billingErrors}</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">6. Class Attendance and Conduct</h2>
                        <p className="leading-relaxed mb-4">
                            Students are expected to:
                        </p>
                        <ul className="list-disc pl-6 space-y-2">
                            {BATCH_TIMING_TERMS.map((item) => (
                                <li key={item}>{item}</li>
                            ))}
                        </ul>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">7. Intellectual Property</h2>
                        <p className="leading-relaxed mb-4">
                            All content, including class recordings, materials, and resources provided by Shakti Yoga Kendra, are protected by copyright and intellectual property laws. Unauthorized use, reproduction, or distribution is prohibited.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">8. Limitation of Liability</h2>
                        <p className="leading-relaxed mb-4">
                            Shakti Yoga Kendra and its instructors are not liable for any injuries, damages, or losses incurred during or as a result of participation in our classes. Students participate at their own risk.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">9. Modifications to Terms</h2>
                        <p className="leading-relaxed mb-4">
                            We may update these Terms from time to time. Changes take effect prospectively from the Last Updated version date shown above and do not retroactively change payments already processed or prior settled billing cycles. Continued use of our services after the effective date constitutes acceptance of the updated Terms.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-serif text-2xl font-bold text-primary mb-4">10. Contact Information</h2>
                        <p className="leading-relaxed mb-4">
                            For questions about these Terms of Service, please contact us:
                        </p>
                        <ul className="list-none space-y-2">
                            <li><strong>Email:</strong> contactus@shaktiyoga.in</li>
                            <li><strong>Phone:</strong> +91 7760222478</li>
                            <li><strong>Address:</strong> LIG 77, Hudco 4th Main Rd, near Netaji Nandanavana Park, Doddangudde, Udupi, Karnataka 576102</li>
                        </ul>
                    </section>
                </div>
            </div>
        </main>
    );
}
