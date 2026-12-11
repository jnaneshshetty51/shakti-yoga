"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

/**
 * Therapist day/week/month calendar of their own 1:1 sessions, with per-member
 * counts for the period. Backed by /api/teacher/calendar.
 */

interface CalSession {
    id: string;
    memberId: string;
    member: string;
    memberEmail: string;
    planId: string | null;
    at: string;
    durationMinutes: number;
    status: string;
    notes: string;
    hasLink: boolean;
}

const VIEWS = ["day", "week", "month"] as const;

function istDateKey(d: Date) {
    return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

function fmtSession(iso: string) {
    return new Date(iso).toLocaleString("en-IN", {
        weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata",
    });
}

export default function TeacherCalendar() {
    const [view, setView] = useState<(typeof VIEWS)[number]>("week");
    const [anchor, setAnchor] = useState<string>(istDateKey(new Date()));
    const [data, setData] = useState<{ sessions: CalSession[]; members: { id: string; name: string; count: number }[] } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/teacher/calendar?view=${view}&date=${anchor}`, { cache: "no-store" });
            if (!res.ok) throw new Error();
            setData(await res.json());
        } catch {
            setError("Couldn't load your calendar. Please try again.");
        } finally {
            setLoading(false);
        }
    }, [view, anchor]);

    useEffect(() => {
        queueMicrotask(load);
    }, [load]);

    function shift(dir: 1 | -1) {
        const d = new Date(`${anchor}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + dir * (view === "day" ? 1 : view === "week" ? 7 : 30));
        setAnchor(istDateKey(d));
    }

    return (
        <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-1.5" role="tablist" aria-label="Calendar view">
                    {VIEWS.map((v) => (
                        <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                            className={`min-h-9 rounded-full border px-4 text-xs font-semibold capitalize transition ${view === v ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"}`}>
                            {v}
                        </button>
                    ))}
                </div>
                <div className="flex items-center gap-2">
                    <button onClick={() => shift(-1)} aria-label="Previous" className="min-h-9 rounded-full border border-neutral-200 px-3 text-sm hover:bg-neutral-50">‹</button>
                    <input type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} className="min-h-9 rounded-lg border border-neutral-300 px-2 text-sm" />
                    <button onClick={() => shift(1)} aria-label="Next" className="min-h-9 rounded-full border border-neutral-200 px-3 text-sm hover:bg-neutral-50">›</button>
                </div>
            </div>

            {loading ? (
                <div className="mt-4 space-y-2" aria-busy="true">
                    {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-neutral-100" />)}
                </div>
            ) : error ? (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                    {error} <button onClick={load} className="font-semibold underline">Retry</button>
                </div>
            ) : (
                <>
                    {data && data.members.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-2">
                            {data.members.map((m) => (
                                <span key={m.id} className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs text-neutral-700">
                                    {m.name} · {m.count} session{m.count === 1 ? "" : "s"}
                                </span>
                            ))}
                        </div>
                    )}
                    <ul className="mt-4 space-y-2">
                        {data && data.sessions.length > 0 ? data.sessions.map((s) => (
                            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-4">
                                <div>
                                    <p className="text-sm font-semibold text-neutral-900">{s.member}</p>
                                    <p className="text-xs text-neutral-500">{fmtSession(s.at)} IST · {s.durationMinutes} min · {s.status.toLowerCase()}</p>
                                </div>
                                <div className="flex gap-2">
                                    {s.hasLink && (
                                        <Link href="/teacher/sessions" className="min-h-9 rounded-full bg-neutral-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-neutral-700">
                                            Open session
                                        </Link>
                                    )}
                                    <Link href="/teacher/sessions" className="min-h-9 rounded-full border border-neutral-200 px-4 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50">
                                        Attendance & notes
                                    </Link>
                                </div>
                            </li>
                        )) : (
                            <li className="rounded-xl border border-dashed border-neutral-200 p-6 text-center text-sm text-neutral-500">
                                No 1:1 sessions in this {view}.
                            </li>
                        )}
                    </ul>
                </>
            )}
        </div>
    );
}
