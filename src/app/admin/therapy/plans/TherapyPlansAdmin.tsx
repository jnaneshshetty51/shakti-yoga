"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/admin/Toast";

/**
 * Admin 1:1 Therapy allocation. The team assigns each member a therapist and
 * a recurring weekly schedule (IST), generates the coming sessions, and can
 * reassign, reschedule the pattern, pause, resume, complete or cancel —
 * every action audited server-side.
 */

interface SessionMini { id: string; date: string; durationMinutes: number | null; status: string }
interface PlanRow {
    id: string;
    status: string;
    sessionsPerWeek: number;
    durationMinutes: number;
    daysOfWeek: string;
    startTime: string | null;
    startDate: string | null;
    endDate: string | null;
    pausedUntil: string | null;
    notes: string | null;
    user: { id: string; name: string; email: string; timezone: string | null };
    therapist: { id: string; name: string } | null;
    sessions: SessionMini[];
}

interface Teacher { id: string; name: string }

const STATUS_TABS = ["AWAITING_ASSIGNMENT", "ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"] as const;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function fmtIst(iso: string) {
    return new Date(iso).toLocaleString("en-IN", {
        weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata",
    });
}

export default function TherapyPlansAdmin() {
    const { showToast } = useToast();
    const [plans, setPlans] = useState<PlanRow[]>([]);
    const [teachers, setTeachers] = useState<Teacher[]>([]);
    const [tab, setTab] = useState<(typeof STATUS_TABS)[number]>("AWAITING_ASSIGNMENT");
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [allocating, setAllocating] = useState<PlanRow | null>(null);
    const [form, setForm] = useState({ therapistId: "", days: [] as string[], startTime: "09:00", durationMinutes: "45", endDate: "" });

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const response = await fetch("/api/admin/therapy/plans", { cache: "no-store" });
            if (!response.ok) throw new Error();
            const data = await response.json();
            setPlans(data.plans);
            setTeachers(data.teachers);
        } catch {
            showToast("error", "Couldn't load therapy plans");
        } finally {
            setLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        queueMicrotask(load);
    }, [load]);

    function openAllocate(p: PlanRow) {
        setAllocating(p);
        setForm({
            therapistId: p.therapist?.id ?? "",
            days: p.daysOfWeek ? p.daysOfWeek.split(",").filter(Boolean) : [],
            startTime: p.startTime ?? "09:00",
            durationMinutes: String(p.durationMinutes ?? 45),
            endDate: p.endDate ? p.endDate.slice(0, 10) : "",
        });
    }

    async function act(planId: string, body: Record<string, unknown>, okMsg: string) {
        setBusyId(planId);
        try {
            const res = await fetch(`/api/admin/therapy/plans/${planId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || "Action failed");
            showToast("success", okMsg);
            setAllocating(null);
            await load();
        } catch (e) {
            showToast("error", e instanceof Error ? e.message : "Action failed");
        } finally {
            setBusyId(null);
        }
    }

    const shown = plans.filter((p) => p.status === tab);

    return (
        <div>
            <div className="mb-4 flex flex-wrap gap-2">
                {STATUS_TABS.map((t) => (
                    <button key={t} onClick={() => setTab(t)}
                        className={`min-h-9 rounded-full border px-4 text-xs font-semibold transition ${tab === t ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"}`}>
                        {t === "AWAITING_ASSIGNMENT" ? "Awaiting assignment" : t.charAt(0) + t.slice(1).toLowerCase()}
                        {t === "AWAITING_ASSIGNMENT" && plans.filter((p) => p.status === "AWAITING_ASSIGNMENT").length > 0 && (
                            <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 text-[10px] text-neutral-900">
                                {plans.filter((p) => p.status === "AWAITING_ASSIGNMENT").length}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="space-y-3" aria-busy="true">
                    {[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-neutral-100" />)}
                </div>
            ) : shown.length === 0 ? (
                <p className="rounded-xl border border-dashed border-neutral-200 p-6 text-center text-sm text-neutral-500">
                    No {tab === "AWAITING_ASSIGNMENT" ? "members waiting for assignment" : tab.toLowerCase() + " plans"}.
                </p>
            ) : (
                <ul className="space-y-3">
                    {shown.map((p) => (
                        <li key={p.id} className="rounded-xl border border-neutral-200 bg-white p-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <p className="font-semibold text-neutral-900">{p.user.name}</p>
                                    <p className="text-xs text-neutral-500">{p.user.email}</p>
                                    <p className="mt-1 text-sm text-neutral-700">
                                        {p.therapist ? <>Therapist: <strong>{p.therapist.name}</strong> · </> : <span className="text-amber-700">No therapist yet · </span>}
                                        {p.daysOfWeek ? `${p.daysOfWeek} ${p.startTime ?? ""} IST · ${p.durationMinutes} min · ${p.sessionsPerWeek}/wk` : "Schedule not set"}
                                    </p>
                                    {p.sessions.length > 0 && (
                                        <p className="mt-1 text-xs text-neutral-500">
                                            Next: {fmtIst(p.sessions[0].date)}
                                        </p>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {(p.status === "AWAITING_ASSIGNMENT" || p.status === "ACTIVE") && (
                                        <button onClick={() => openAllocate(p)} disabled={busyId === p.id}
                                            className="min-h-9 rounded-full bg-neutral-900 px-4 text-xs font-semibold text-white hover:bg-neutral-700 disabled:opacity-60">
                                            {p.therapist ? "Edit schedule" : "Allocate"}
                                        </button>
                                    )}
                                    {p.therapist && p.status === "ACTIVE" && (
                                        <button onClick={() => act(p.id, { action: "pause" }, "Plan paused")} disabled={busyId === p.id}
                                            className="min-h-9 rounded-full border border-neutral-200 px-4 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-60">
                                            Pause
                                        </button>
                                    )}
                                    {p.status === "PAUSED" && (
                                        <button onClick={() => act(p.id, { action: "resume" }, "Plan resumed")} disabled={busyId === p.id}
                                            className="min-h-9 rounded-full border border-emerald-200 bg-emerald-50 px-4 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60">
                                            Resume
                                        </button>
                                    )}
                                    {(p.status === "ACTIVE" || p.status === "PAUSED") && (
                                        <button onClick={() => act(p.id, { action: "complete" }, "Plan marked complete")} disabled={busyId === p.id}
                                            className="min-h-9 rounded-full border border-neutral-200 px-4 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-60">
                                            Complete
                                        </button>
                                    )}
                                </div>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {allocating && (
                <div className="fixed inset-0 z-50 flex items-end justify-center bg-neutral-900/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Allocate therapist and schedule">
                    <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
                        <h3 className="text-base font-semibold text-neutral-900">Allocate — {allocating.user.name}</h3>
                        <div className="mt-4 space-y-3">
                            <label className="block text-sm">
                                <span className="font-medium text-neutral-700">Therapist</span>
                                <select value={form.therapistId} onChange={(e) => setForm({ ...form, therapistId: e.target.value })}
                                    className="mt-1 min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-sm">
                                    <option value="">Pick a therapist…</option>
                                    {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                </select>
                            </label>
                            <div>
                                <span className="text-sm font-medium text-neutral-700">Days each week</span>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                    {DAYS.map((d) => (
                                        <button key={d} type="button"
                                            onClick={() => setForm({ ...form, days: form.days.includes(d) ? form.days.filter((x) => x !== d) : [...form.days, d] })}
                                            className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${form.days.includes(d) ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-600"}`}>
                                            {d}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="flex gap-3">
                                <label className="block flex-1 text-sm">
                                    <span className="font-medium text-neutral-700">Start time (IST)</span>
                                    <input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                                        className="mt-1 min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-sm" />
                                </label>
                                <label className="block w-24 text-sm">
                                    <span className="font-medium text-neutral-700">Min</span>
                                    <input type="number" min={15} max={180} step={5} value={form.durationMinutes}
                                        onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })}
                                        className="mt-1 min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-sm" />
                                </label>
                            </div>
                            <label className="block text-sm">
                                <span className="font-medium text-neutral-700">End date (optional)</span>
                                <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                                    className="mt-1 min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-sm" />
                            </label>
                        </div>
                        <div className="mt-5 flex justify-end gap-2">
                            <button onClick={() => setAllocating(null)} className="min-h-11 rounded-full border border-neutral-200 px-5 text-sm font-semibold text-neutral-700 hover:bg-neutral-50">
                                Cancel
                            </button>
                            <button
                                onClick={() => act(allocating.id, {
                                    action: "allocate",
                                    therapistId: form.therapistId,
                                    daysOfWeek: form.days.join(","),
                                    startTime: form.startTime,
                                    durationMinutes: form.durationMinutes,
                                    endDate: form.endDate || undefined,
                                }, "Therapist and schedule allocated")}
                                disabled={busyId === allocating.id || !form.therapistId || form.days.length === 0}
                                className="min-h-11 rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-60">
                                Allocate & notify
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
