"use client";

import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import {
    THERAPY_ASSESSMENT_CTA,
    THERAPY_CONSULTATION_CTA,
    buildAssessmentHref,
    buildConsultationGateHref,
} from "@/lib/therapy-journey";

interface TherapyJourneyActionsProps {
    priceStr: string;
    centered?: boolean;
}

export default function TherapyJourneyActions({
    priceStr,
    centered = false,
}: TherapyJourneyActionsProps) {
    const { user, isLoading } = useAuth();
    const isSignedIn = Boolean(user);

    const assessmentHref = buildAssessmentHref();
    const consultationHref = buildConsultationGateHref(isSignedIn);

    return (
        <div className={centered ? "max-w-2xl mx-auto text-center" : ""}>
            <div className={`mb-4 ${centered ? "justify-center" : ""} flex flex-wrap items-baseline gap-2`}>
                <span className="font-sans text-sm font-bold text-primary">
                    1:1 Therapy Plan: {priceStr}
                </span>
                <span className="font-sans text-xs text-text/70">
                    — Assessment &amp; initial 15-min consultation are free; no charge until you choose to subscribe.
                </span>
            </div>

            <div className={`flex flex-col sm:flex-row gap-4 w-full ${centered ? "justify-center" : ""}`}>
                <Link
                    href={assessmentHref}
                    className="w-full sm:w-auto px-6 py-3.5 bg-primary text-white font-sans text-sm uppercase tracking-widest rounded hover:bg-secondary transition-colors text-center font-bold shadow-sm"
                >
                    {THERAPY_ASSESSMENT_CTA}
                </Link>
                <Link
                    href={consultationHref}
                    className="w-full sm:w-auto px-6 py-3.5 border border-primary text-primary font-sans text-sm uppercase tracking-widest rounded hover:bg-primary/5 transition-colors text-center font-bold"
                >
                    {THERAPY_CONSULTATION_CTA}
                </Link>
            </div>

            <div className={`mt-4 space-y-1.5 text-xs text-text/65 ${centered ? "mx-auto max-w-xl" : ""}`}>
                {!isLoading && !isSignedIn && (
                    <p>
                        A free Shakti account is required before booking or saving your assessment so we can keep your health notes private and send your meeting link.
                    </p>
                )}
                <p>
                    1:1 Yoga Therapy is supportive and complementary—it does not diagnose conditions or replace care from your physician or medical specialist.
                </p>
            </div>
        </div>
    );
}
