"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

/**
 * My 1:1 Yoga Therapy — the member-facing view. Members never pick a slot:
 * before allocation they see the "Awaiting Therapist and Schedule Assignment"
 * state (with an enrol button if they haven't enrolled yet); after allocation
 * they see their therapist and upcoming sessions in their own timezone.
 */

interface SessionRow {
    id: string;
    date: string;
    localDate: string;
    durationMinutes: number;
    status: string;
    hasMeetingLink: boolean;
    notes: string | null;
}

interface PlanRow {
    id: string;
    status: string;
    therapist: { id: string; name: string } | null;
    sessionsPerWeek: number;
    durationMinutes: number;
    daysOfWeek: string;
    startTime: string | null;
    startDate: string | null;
    endDate: string | null;
    pausedUntil: string | null;
    assignedAt: string | null;
}

const DAY_LABELS: Record<string, string> = {
    Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday",
    Fri: "Friday", Sat: "Saturday", Sun: "Sunday",
};

function prettyDays(days: string): string {
    return days.split(",").map((d) => DAY_LABELS[d.trim()] ?? d.trim()).join(", ");
}

const STATUS_TONE: Record<string, string> = {
    CONFIRMED: "text-emerald-700 bg-emerald-50 border-emerald-200",
    PENDING: "text-amber-700 bg-amber-50 border-amber-200",
    CANCELLED: "text-neutral-500 bg-neutral-50 border-neutral-200",
    COMPLETED: "text-sky-700 bg-sky-50 border-sky-200",
    NO_SHOW: "text-rose-700 bg-rose-50 border-rose-200",
};

export default function TherapyPlanView() {
    const [data, setData] = useState<{
        plan: PlanRow | null;
        state: string;
        awaitingAssignment?: boolean;
        sessions: SessionRow[];
        timezone: string;
    } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [joinError, setJoinError] = useState("");
    const [joining, setJoining] = useState<string | null>(null);
    const [enrolling, setEnrolling] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch("/api/therapy/plan", { cache: "no-store" });
            if (!res.ok) throw new Error("Failed to load your therapy plan");
            setData(await res.json());
        } catch {
            setError("Couldn't load your therapy plan. Please try again.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        queueMicrotask(load);
    }, [load]);

    async function join(id: string) {
        setJoining(id);
        setJoinError("");
        try {
            const response = await fetch(`/api/bookings/${encodeURIComponent(id)}`, { cache: "no-store" });
            const body = await response.json();
            if (!response.ok) throw new Error(body.error || "Unable to join this session.");
            const url = new URL(body.meetingLink);
            if (url.protocol !== "https:") throw new Error("This session needs a valid meeting link.");
            window.location.assign(url.href);
        } catch (e) {
            setJoinError(e instanceof Error ? e.message : "Unable to join this session.");
        } finally {
            setJoining(null);
        }
    }

    async function enrol() {
        setEnrolling(true);
        setError(null);
        try {
            const res = await fetch("/api/therapy/plan", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({}),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || "Couldn't enrol right now");
            await load();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Couldn't enrol right now.");
        } finally {
            setEnrolling(false);
        }
    }

    if (loading) {
        return (
            <div className="animate-pulse space-y-3" aria-busy="true">
                <div className="h-24 rounded-2xl bg-neutral-100" />
                <div className="h-40 rounded-2xl bg-neutral-100" />
            </div>
        );
    }

    if (error) {
        return (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                {error}{" "}
                <button onClick={load} className="ml-2 font-semibold underline">Retry</button>
            </div>
        );
    }

    if (!data) return null;

    // Not enrolled yet — the only action is to enrol.
    const enrollment = (
            <section className="rounded-2xl border border-neutral-200 bg-white p-6 text-center">
                <h3 className="text-lg font-semibold text-neutral-900">Start your 1:1 Yoga Therapy plan</h3>
                <p className="mx-auto mt-2 max-w-md text-sm text-neutral-600">
                    Enrol and the Shakti team will assign your therapist and fix your weekly session schedule. You don&apos;t pick slots yourself — we build the schedule around you.
                </p>
                <button
                    onClick={enrol}
                    disabled={enrolling}
                    className="mt-4 inline-flex min-h-11 items-center rounded-full bg-neutral-900 px-6 text-sm font-semibold text-white transition hover:bg-neutral-700 disabled:opacity-60"
                >
                    {enrolling ? "Enrolling…" : "Enrol for schedule assignment"}
                </button>
            </section>
    );
    if (data.state === "NONE") return enrollment;

    const plan = data.plan;

    // Enrolled, waiting for the Shakti team to allocate.
    const waiting = data.state === "AWAITING_ASSIGNMENT";
    const waitingNotice = (
            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6">
                <h3 className="text-lg font-semibold text-amber-900">Awaiting Therapist and Schedule Assignment</h3>
                <p className="mt-2 text-sm text-amber-800">
                    You&apos;re enrolled. The Shakti team is matching you with a therapist and fixing your weekly session times —
                    you&apos;ll get a notification here and by email the moment your schedule is ready. No need to book anything.
                </p>
            </section>
    );
    if (waiting && !data.sessions.length) return waitingNotice;

    const upcoming = data.sessions;
    const therapistName = plan?.therapist?.name ?? "Your therapist";

    return (
        <div className="space-y-4">
            {!plan && enrollment}
            {waiting && waitingNotice}
            {plan && !waiting && <section className="rounded-2xl border border-neutral-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h3 className="text-base font-semibold text-neutral-900">Your therapist: {therapistName}</h3>
                        <p className="mt-1 text-sm text-neutral-600">
                            {plan?.status === "PAUSED"
                                ? "Your plan is paused — sessions resume when the Shakti team reactivates it."
                                : `${prettyDays(plan.daysOfWeek)}${plan.startTime ? ` · ${plan.startTime} IST` : ""} · ${plan.durationMinutes} min · ${plan.sessionsPerWeek}/week`}
                        </p>
                        <p className="mt-1 text-xs text-neutral-400">All times shown in your timezone ({data.timezone}).</p>
                    </div>
                    <span className={`rounded-full border px-3 py-1 text-xs font-medium ${plan.status === "ACTIVE" ? STATUS_TONE.CONFIRMED : plan.status === "PAUSED" ? STATUS_TONE.PENDING : STATUS_TONE.CANCELLED}`}>
                        {plan.status.charAt(0) + plan.status.slice(1).toLowerCase()}
                    </span>
                </div>
            </section>}

            <section className="rounded-2xl border border-neutral-200 bg-white p-5">
                <h4 className="text-sm font-semibold text-neutral-900">Upcoming sessions</h4>
                {upcoming.length === 0 ? (
                    <p className="mt-2 text-sm text-neutral-600">
                        {plan?.status === "PAUSED"
                            ? "No sessions scheduled while your plan is paused."
                            : "Your next sessions are being scheduled — check back shortly."}
                    </p>
                ) : (
                    <ul className="mt-3 divide-y divide-neutral-100">
                        {upcoming.map((s) => (
                            <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                                <div>
                                    <p className="text-sm font-medium text-neutral-900">{s.localDate}</p>
                                    <p className="text-xs text-neutral-500">{s.durationMinutes} min · {s.status.charAt(0) + s.status.slice(1).toLowerCase()}</p>
                                </div>
                                {s.hasMeetingLink && (
                                    <button type="button" disabled={joining !== null} onClick={() => join(s.id)} className="min-h-11 rounded-full border border-neutral-200 px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50">
                                        {joining === s.id ? "Opening…" : "Join"}
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {joinError && <p role="alert">{joinError}</p>}
            <p className="px-1 text-xs text-neutral-500">
                Need to move a session? The Shakti team handles all rescheduling —{" "}
                <Link href="/contact" className="font-semibold underline">contact us</Link> and we&apos;ll fit you in.
            </p>
        </div>
    );
}
