"use client";

import { useState } from "react";
import PageHeader from "@/components/PageHeader";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";

export type TimeZoneKey = "IST" | "EST" | "PST" | "GMT" | "AEST";

export interface EverydayBatch {
    id: string;
    name: string;
    planType: string;
    durationMin: number;
    teacherName: string | null;
    schedule: Record<TimeZoneKey, { time: string; daysLabel: string }>;
}

const TIMEZONE_LABELS: Record<TimeZoneKey, { name: string; region: string }> = {
    IST: { name: "India (IST)", region: "India Standard Time (UTC+5:30)" },
    EST: { name: "US East (EST/EDT)", region: "New York, Toronto, Atlanta" },
    PST: { name: "US West (PST/PDT)", region: "California, Vancouver, Seattle" },
    GMT: { name: "UK & Europe (GMT/BST)", region: "London, Dublin, Western Europe" },
    AEST: { name: "Australia (AEST/AEDT)", region: "Sydney and Melbourne" },
};

const PLAN_BADGE: Record<string, { label: string; className: string }> = {
    EVERYDAY_YOGA: { label: "Everyday Yoga", className: "bg-emerald-100 text-emerald-800" },
    TRIAL: { label: "Free Trial Batch", className: "bg-blue-100 text-blue-800" },
    FAMILY: { label: "Family & Group", className: "bg-amber-100 text-amber-800" },
    STARTER: { label: "Starter Batch", className: "bg-emerald-100 text-emerald-800" },
};

export default function EverydayYogaClient({
    videoSrc,
    videoTitle,
    batches,
}: {
    videoSrc: string;
    videoTitle: string;
    batches: EverydayBatch[];
}) {
    const [selectedTz, setSelectedTz] = useState<TimeZoneKey>("IST");
    const { user } = useAuth();
    const canBook = !!user && user.role !== "visitor";
    const showTrial = !user || (user.role === "visitor" && user.trialEligible === true);

    return (
        <main className="bg-background min-h-screen">
            <PageHeader
                title="Live Online Yoga Classes for Students in the US"
                subtitle="Practice live with teachers in India. See class times in US Eastern time, or choose your region below."
            />

            <div className="mx-auto flex flex-wrap justify-center gap-3 px-4 pb-8">
                {showTrial && (
                    <Link href="/trial" className="rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white">
                        Book a Free Trial Class
                    </Link>
                )}
                <a href="#class-times" className="rounded-xl border border-primary px-6 py-3 text-sm font-semibold text-primary">
                    See Class Times
                </a>
                {showTrial && <p className="w-full text-center text-sm text-text/70">One live class free. No card needed.</p>}
            </div>

            {/* Video Class Preview Section */}
            <section className="py-12 sm:py-16 px-4 sm:px-8 bg-stone-900 text-white">
                <div className="max-w-4xl mx-auto">
                    <div className="text-center mb-8">
                        <span className="text-secondary text-xs font-bold uppercase tracking-widest block mb-2">Class Preview</span>
                        <h2 className="font-serif text-2xl sm:text-3xl text-white font-bold">
                            {videoTitle || "What to Expect on Your Mat"}
                        </h2>
                        <p className="text-white/70 text-sm mt-2 max-w-xl mx-auto">
                            Authentic, steady movement synchronized with breath. Our teachers observe your camera feed and offer verbal postural cues throughout.
                        </p>
                    </div>

                    <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-black shadow-2xl border border-white/10">
                        <video
                            key={videoSrc}
                            src={videoSrc}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-cover"
                            aria-label={videoTitle || "Class Preview"}
                        >
                            Your browser does not support HTML5 video.
                        </video>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 text-xs text-white/80 text-center sm:text-left">
                        <div className="p-3.5 bg-white/5 rounded-xl border border-white/10">
                            <span className="text-emerald-400 font-bold block mb-1">✦ Real-time feedback</span>
                            Teachers watch camera feeds and cue safe posture adjustments live.
                        </div>
                        <div className="p-3.5 bg-white/5 rounded-xl border border-white/10">
                            <span className="text-emerald-400 font-bold block mb-1">✦ Guided Pranayama</span>
                            Every session closes with 10–15 minutes of structured breathwork.
                        </div>
                        <div className="p-3.5 bg-white/5 rounded-xl border border-white/10">
                            <span className="text-emerald-400 font-bold block mb-1">✦ 24-Hr Recordings</span>
                            Miss a morning slot? Replay today&apos;s recording directly from your portal.
                        </div>
                    </div>
                </div>
            </section>

            {/* Interactive Schedule Section with Timezone Switcher */}
            <section id="class-times" className="py-14 sm:py-20 px-4 sm:px-8 max-w-5xl mx-auto">
                <div className="text-center mb-10">
                    <span className="text-secondary text-xs font-bold uppercase tracking-widest block mb-2">Live Weekly Schedule</span>
                    <h2 className="font-serif text-3xl sm:text-4xl text-primary font-bold">Find Your Ideal Class Time</h2>
                    <p className="font-sans text-xs sm:text-sm text-text/70 mt-2">
                        Live guided group sessions across global time zones. Select your region below to view exact local class timings.
                    </p>
                </div>

                {/* Time Zone Buttons */}
                <div className="flex flex-wrap justify-center gap-2 sm:gap-3 mb-8">
                    {(Object.keys(TIMEZONE_LABELS) as TimeZoneKey[]).map((tz) => (
                        <button
                            key={tz}
                            aria-pressed={selectedTz === tz}
                            onClick={() => setSelectedTz(tz)}
                            className={`px-4 py-2.5 rounded-full text-xs font-bold uppercase tracking-wider transition-all ${
                                selectedTz === tz
                                    ? "bg-primary text-white shadow-md transform scale-105"
                                    : "bg-white text-text/70 border border-primary/10 hover:border-secondary hover:text-secondary"
                            }`}
                        >
                            {TIMEZONE_LABELS[tz].name}
                        </button>
                    ))}
                </div>

                <p className="text-center text-xs text-text/60 mb-6 italic">
                    Showing times for: <span className="font-bold text-primary">{TIMEZONE_LABELS[selectedTz].region}</span>
                </p>

                {/* Schedule Table */}
                <div className="bg-white rounded-2xl shadow-sm border border-primary/15 overflow-hidden">
                    {batches.length === 0 ? (
                        <div className="p-10 text-center text-sm text-text/70">
                            Live batch timings are being updated.{" "}
                            <Link href="/checkout?plan=everyday" className="font-semibold text-secondary hover:underline">
                                Choose a membership
                            </Link>{" "}
                            and we&apos;ll help match you with a slot.
                        </div>
                    ) : (
                        <div className="divide-y divide-gray-100">
                            {batches.map((slot) => {
                                const badge = PLAN_BADGE[slot.planType] ?? PLAN_BADGE.EVERYDAY_YOGA;
                                return (
                                    <div
                                        key={slot.id}
                                        className="p-5 sm:p-6 hover:bg-accent/15 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4"
                                    >
                                        <div className="md:w-1/3">
                                            <span className="font-mono text-base sm:text-lg font-bold text-primary block">
                                                {slot.schedule[selectedTz].time}
                                            </span>
                                            <span className="font-serif text-lg text-text font-bold mt-0.5 block">
                                                {slot.name}
                                            </span>
                                            <span
                                                className={`inline-block mt-2 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${badge.className}`}
                                            >
                                                {badge.label}
                                            </span>
                                        </div>

                                        <div className="md:w-1/2">
                                            <p className="font-sans text-xs sm:text-sm text-text/75 leading-relaxed">
                                                {slot.schedule[selectedTz].daysLabel} · {slot.durationMin} min live on Google Meet
                                                {slot.teacherName ? ` · Guided by ${slot.teacherName}` : ""}
                                            </p>
                                        </div>

                                        <div className="md:w-1/6 flex md:justify-end">
                                            {canBook ? (
                                                <Link
                                                    href="/dashboard/classes"
                                                    className="inline-block px-4 py-2 bg-secondary text-white text-xs font-bold uppercase tracking-wider rounded-lg hover:bg-primary transition-colors text-center"
                                                >
                                                    See My Classes →
                                                </Link>
                                            ) : (
                                                <Link
                                                    href={showTrial ? "/trial" : "/checkout?plan=everyday"}
                                                    className="inline-block px-4 py-2 bg-secondary text-white text-xs font-bold uppercase tracking-wider rounded-lg hover:bg-primary transition-colors text-center"
                                                >
                                                    {showTrial ? "Try a Free Class →" : "See Membership →"}
                                                </Link>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="mt-10 text-center space-y-4">
                    <p className="font-sans text-xs sm:text-sm text-text/60">
                        Everyday Yoga monthly membership includes 20 live classes per cycle. Classes run live on Google Meet.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-4 justify-center pt-2">
                        <Link
                            href="/checkout?plan=everyday"
                            className="px-8 py-3.5 bg-secondary text-white font-sans font-bold uppercase tracking-widest text-xs rounded-xl hover:bg-primary transition-colors shadow-md text-center"
                        >
                            Start Everyday Yoga
                        </Link>
                        <Link
                            href="/programs"
                            className="px-8 py-3.5 border-2 border-primary text-primary font-sans font-bold uppercase tracking-widest text-xs rounded-xl hover:bg-primary hover:text-white transition-colors text-center"
                        >
                            Compare All Plans
                        </Link>
                    </div>
                    <p className="font-sans text-xs text-text/50">
                        Not ready for a membership?{" "}
                        <Link href="/trial" className="font-semibold text-secondary hover:underline">
                            Book one free trial class
                        </Link>{" "}
                        — it is optional, and it never blocks a paid booking.
                    </p>
                </div>
            </section>
        </main>
    );
}
