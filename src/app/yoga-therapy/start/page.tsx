"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
    THERAPY_ASSESSMENT_CTA,
    THERAPY_ASSESSMENT_PATH,
    THERAPY_CONSULTATION_CTA,
    THERAPY_CONSULTATION_PATH,
} from "@/lib/therapy-journey";

function TherapyStartContent() {
    const { user, isLoading } = useAuth();
    const router = useRouter();
    const searchParams = useSearchParams();
    const intent = searchParams.get("intent");
    const isConsultationIntent = intent === "consultation";
    const [therapyPriceStr, setTherapyPriceStr] = useState<string | null>(null);

    useEffect(() => {
        if (!isLoading && user && isConsultationIntent) {
            router.replace(THERAPY_CONSULTATION_PATH);
        }
    }, [isLoading, user, isConsultationIntent, router]);

    useEffect(() => {
        let active = true;
        fetch("/api/plans")
            .then((r) => r.json())
            .then((d) => {
                if (!active) return;
                const match = (d?.plans ?? []).find((p: { key: string }) => p.key === "therapy");
                if (match && typeof match.price === "number") {
                    const sym = match.currency === "USD" ? "$" : "₹";
                    setTherapyPriceStr(`${sym}${match.price.toLocaleString(match.currency === "USD" ? "en-US" : "en-IN")}/mo`);
                }
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);

    if (isConsultationIntent && !isLoading && !user) {
        return (
            <main className="min-h-screen flex items-center justify-center bg-accent/30 py-20 px-4">
                <div className="max-w-lg w-full bg-white p-8 rounded-2xl shadow-xl border-t-4 border-primary text-center">
                    <span className="inline-block px-3 py-1 bg-primary/10 text-primary text-xs font-bold uppercase tracking-widest rounded-full mb-4">
                        Free Account Required
                    </span>
                    <h1 className="font-serif text-3xl text-primary mb-3">Book Your Free 15-Minute Consultation</h1>
                    <p className="text-text/75 text-sm sm:text-base leading-relaxed mb-6">
                        A free Shakti account is required before scheduling so we can send your Google Meet link, match you with a senior therapist, and let you reschedule anytime. No card or payment is required.
                    </p>

                    <div className="space-y-3 mb-6">
                        <Link
                            href={`/signup?from=${encodeURIComponent(THERAPY_CONSULTATION_PATH)}`}
                            className="block w-full py-3.5 bg-secondary text-white font-bold uppercase tracking-widest text-sm rounded-full hover:bg-primary transition-colors shadow-sm"
                        >
                            Create Free Account &amp; Continue
                        </Link>
                        <Link
                            href={`/login?from=${encodeURIComponent(THERAPY_CONSULTATION_PATH)}`}
                            className="block w-full py-3.5 border-2 border-primary text-primary font-bold uppercase tracking-widest text-sm rounded-full hover:bg-primary/5 transition-colors"
                        >
                            Log In to Existing Account
                        </Link>
                    </div>

                    <div className="pt-5 border-t border-gray-100 text-xs text-text/65 space-y-2">
                        <p>
                            Want to share your health background first?{" "}
                            <Link href={THERAPY_ASSESSMENT_PATH} className="font-semibold text-primary underline">
                                {THERAPY_ASSESSMENT_CTA}
                            </Link>
                        </p>
                        <p>
                            1:1 Yoga Therapy is supportive and complementary—it does not replace diagnosis or care from your physician.
                        </p>
                    </div>
                </div>
            </main>
        );
    }

    return (
        <main className="min-h-screen flex items-center justify-center bg-accent/30 py-20 px-4">
            <div className="max-w-4xl w-full">
                <div className="text-center mb-10">
                    <h1 className="font-serif text-4xl text-primary mb-4">Begin Your 1:1 Therapy Journey</h1>
                    <p className="text-lg text-text/75 max-w-2xl mx-auto">
                        Start with a 5-minute health assessment or a free 15-minute call. Neither step charges your card or subscribes you to a plan.
                    </p>
                    {therapyPriceStr && (
                        <p className="mt-3 text-sm font-semibold text-primary">
                            1:1 Yoga Therapy Plan: {therapyPriceStr} <span className="font-normal text-text/65">(optional, after assessment review)</span>
                        </p>
                    )}
                    {!isLoading && !user && (
                        <p className="mt-2 text-xs text-text/65">
                            A free Shakti account is required before booking or saving your assessment so your health notes stay private and your destination is saved through login or sign-up.
                        </p>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    {/* Primary CTA: Therapy Assessment */}
                    <div className="bg-white p-8 rounded-lg shadow-lg border-t-4 border-secondary relative overflow-hidden transform hover:-translate-y-1 transition-all flex flex-col justify-between">
                        <div className="absolute top-0 right-0 bg-secondary text-white text-xs font-bold px-3 py-1 uppercase tracking-widest rounded-bl">
                            Recommended
                        </div>
                        <div>
                            <div className="h-12 w-12 bg-green-100 text-green-700 rounded-full flex items-center justify-center text-xl font-bold mb-6">
                                1
                            </div>
                            <h2 className="font-serif text-2xl text-gray-800 mb-2">{THERAPY_ASSESSMENT_CTA}</h2>
                            <p className="text-text/70 text-sm mb-6 min-h-[3rem]">
                                Complete our 5-minute health intake confidentially. A Shakti therapist reviews it and recommends the right 1:1 path before you ever choose a paid plan.
                            </p>
                            <ul className="space-y-3 mb-8 text-sm text-gray-600">
                                <li className="flex items-center gap-2">✓ 5-minute confidential health intake</li>
                                <li className="flex items-center gap-2">✓ Reviewed by a Shakti therapist</li>
                                <li className="flex items-center gap-2">✓ Free to submit — no payment taken upfront</li>
                            </ul>
                        </div>
                        <Link
                            href={THERAPY_ASSESSMENT_PATH}
                            className="block w-full py-3.5 bg-secondary text-white font-bold uppercase tracking-widest text-xs text-center rounded hover:bg-primary transition-colors shadow-md"
                        >
                            {THERAPY_ASSESSMENT_CTA}
                        </Link>
                    </div>

                    {/* Secondary CTA: Free 15-Minute Consultation */}
                    <div className="bg-white p-8 rounded-lg shadow-lg border border-gray-100 hover:border-primary/30 transition-all transform hover:-translate-y-1 flex flex-col justify-between">
                        <div>
                            <div className="h-12 w-12 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center text-xl font-bold mb-6">
                                2
                            </div>
                            <h2 className="font-serif text-2xl text-gray-800 mb-2">{THERAPY_CONSULTATION_CTA}</h2>
                            <p className="text-text/70 text-sm mb-6 min-h-[3rem]">
                                Prefer to speak with someone first? Schedule a free 15-minute discovery call to discuss your concerns and understand how 1:1 therapy works.
                            </p>
                            <ul className="space-y-3 mb-8 text-sm text-gray-600">
                                <li className="flex items-center gap-2">✓ 15-minute discovery conversation</li>
                                <li className="flex items-center gap-2">✓ Clarify questions before committing</li>
                                <li className="flex items-center gap-2">✓ Free account required — zero obligation</li>
                            </ul>
                        </div>
                        <Link
                            href={user ? THERAPY_CONSULTATION_PATH : "/yoga-therapy/start?intent=consultation"}
                            className="block w-full py-3.5 border-2 border-primary text-primary font-bold uppercase tracking-widest text-xs text-center rounded hover:bg-primary hover:text-white transition-colors"
                        >
                            {THERAPY_CONSULTATION_CTA}
                        </Link>
                    </div>
                </div>

                <div className="mt-8 bg-white/85 rounded-xl p-5 border border-primary/10 text-xs text-text/70 space-y-2 text-center max-w-3xl mx-auto">
                    <p>
                        <strong>When does the 60-minute initial consultation happen?</strong> Once your assessment is reviewed and you subscribe to a 1:1 Yoga Therapy plan, Shakti Yoga schedules and confirms your comprehensive 60-minute initial consultation with your assigned therapist.
                    </p>
                    <p>
                        1:1 Yoga Therapy offers complementary, individualized practice support and is not a substitute for professional medical diagnosis or emergency care.
                    </p>
                </div>
            </div>
        </main>
    );
}

export default function TherapyStartPage() {
    return (
        <Suspense fallback={<main className="min-h-screen flex items-center justify-center bg-accent/30"><p className="text-text/50">Loading…</p></main>}>
            <TherapyStartContent />
        </Suspense>
    );
}
