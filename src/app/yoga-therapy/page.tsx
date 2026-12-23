import PageHeader from "@/components/PageHeader";
import YogaTherapy from "@/components/YogaTherapy";
import TherapyJourneyActions from "@/components/TherapyJourneyActions";
import { priceFor, formatPrice } from "@/lib/pricing";
import { resolvedPlans } from "@/lib/plans";
import { resolveRegion } from "@/lib/region";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "1:1 Yoga Therapy",
    description: "Personalised one-on-one yoga therapy for chronic pain, anxiety, hormonal balance and recovery — with a real health assessment and a plan built for you.",
    alternates: { canonical: "/yoga-therapy" },
};

export default async function TherapyPage() {
    const [region, PLANS] = await Promise.all([resolveRegion(), resolvedPlans()]);
    const p = priceFor(PLANS.therapy, region);
    const priceStr = `${formatPrice(p.amount, p.currency)}/mo`;
    return (
        <main>
            <PageHeader
                title="Yoga Therapy 1:1"
                subtitle="Personalized healing journeys tailored to your unique physical and emotional needs."
            />

            <YogaTherapy />

            {/* Therapeutic Video Walkthrough */}
            <section className="py-16 px-4 sm:px-8 bg-stone-900 text-white">
                <div className="max-w-4xl mx-auto">
                    <div className="text-center mb-8">
                        <span className="text-secondary text-xs font-bold uppercase tracking-widest block mb-2">
                            Therapeutic Methodology
                        </span>
                        <h2 className="font-serif text-2xl sm:text-3xl text-white font-bold">
                            Inside a 1:1 Therapy Session
                        </h2>
                        <p className="text-white/70 text-sm mt-2 max-w-xl mx-auto">
                            See how we adapt gentle micro-movements, alignment props, and paced breathing to support spinal comfort and mobility at your pace—without claiming guaranteed relief or medical cures.
                        </p>
                    </div>

                    <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-black shadow-2xl border border-white/10">
                        <video
                            src="/videos/gentle-therapy.mp4"
                            controls
                            playsInline
                            className="w-full h-full object-cover"
                        >
                            Your browser does not support HTML5 video.
                        </video>
                    </div>
                </div>
            </section>

            <section className="py-20 px-4 sm:px-8 bg-accent/30">
                <div className="max-w-4xl mx-auto text-center">
                    <h2 className="font-serif text-3xl text-primary mb-4">Health concerns we support</h2>
                    <p className="text-sm text-text/70 max-w-2xl mx-auto mb-8">
                        Personalized mind–body practice, adapted breathwork, and gentle movement that may help support day-to-day comfort alongside appropriate medical care. Results vary by individual.
                    </p>
                    <div className="flex flex-wrap justify-center gap-4 mb-12">
                        {["Back Pain", "Sciatica", "Anxiety & Depression", "PCOS/PCOD", "Thyroid Issues", "Insomnia", "Hypertension", "Post-Natal Recovery", "Diabetes", "Menstrual Issues", "Obesity"].map((condition, index) => (
                            <span key={index} className="px-6 py-3 bg-white rounded-full shadow-sm text-text font-sans border border-primary/10">
                                {condition}
                            </span>
                        ))}
                    </div>

                    <div className="bg-white p-8 rounded-lg shadow-lg border-l-4 border-secondary text-left max-w-2xl mx-auto">
                        <h3 className="font-serif text-xl text-secondary mb-4">How it works</h3>
                        <ol className="list-decimal list-inside space-y-3 font-sans text-text/80 text-sm sm:text-base">
                            <li>
                                <strong>5-Minute Assessment or Free 15-Minute Consultation:</strong> Start by submitting your confidential health assessment (or book a free 15-minute discovery call first with a free Shakti account). Submitting an assessment never charges your card.
                            </li>
                            <li>
                                <strong>60-Minute Detailed Initial Consultation:</strong> Takes place once a therapist reviews your assessment and you enrol in a 1:1 Therapy plan, subject to scheduling confirmation by Shakti Yoga.
                            </li>
                            <li>
                                <strong>Custom Plan &amp; Guided Sessions:</strong> Your assigned therapist tailors each 1:1 practice with safe modifications, props, and paced breathing.
                            </li>
                            <li>
                                <strong>Progress Tracking:</strong> Regular check-ins and thoughtful adjustments as your comfort and capacity evolve.
                            </li>
                        </ol>
                        <p className="mt-5 pt-4 border-t border-gray-100 text-xs text-text/65">
                            Yoga therapy is an evidence-informed complementary wellness practice—not a medical diagnosis, emergency service, or guaranteed cure. For acute, severe, or worsening symptoms, please consult a qualified healthcare provider.{" "}
                            <a
                                href="https://www.nccih.nih.gov/health/yoga-effectiveness-and-safety/"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary underline hover:text-secondary"
                            >
                                Learn more about yoga effectiveness &amp; safety (NCCIH)
                            </a>
                            .
                        </p>
                    </div>

                    <div className="mt-12">
                        <TherapyJourneyActions priceStr={priceStr} centered />
                    </div>
                </div>
            </section>
        </main>
    );
}
