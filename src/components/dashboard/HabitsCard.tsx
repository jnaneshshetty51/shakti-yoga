"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Daily habits on the web dashboard — the same data as the app's Daily Habits
 * screen (GET/POST /api/me/habits), so water and mindful minutes logged here
 * show up in the app and vice versa. Steps sync from the phone's health app.
 */

type Habit = { kind: "water" | "steps" | "mindful"; label: string; unit: string; goal: number; icon: string; value: number; done: boolean; streak: number; source: string | null };
type Badge = { key: string; title: string; description: string; icon: string; rewardInr?: number; earnedAt: string | null };
type Data = { habits: Habit[]; week: { day: string; goalsMet: number }[]; badges: Badge[]; walletInr: number; maxRewardInr: number };

export default function HabitsCard() {
    const [data, setData] = useState<Data | null>(null);
    const [busy, setBusy] = useState<string | null>(null);

    const load = useCallback(async () => {
        const res = await fetch("/api/me/habits", { cache: "no-store" });
        if (res.ok) setData(await res.json());
    }, []);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount
    useEffect(() => { load(); }, [load]);

    const save = async (kind: Habit["kind"], value: number) => {
        setBusy(kind);
        try {
            const res = await fetch("/api/me/habits", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kind, value: Math.max(0, value) }),
            });
            if (res.ok) setData(await res.json());
        } finally {
            setBusy(null);
        }
    };

    if (!data) return null;
    const earned = data.badges.filter((b) => b.earnedAt).length;

    return (
        <section className="mb-8 rounded-2xl border border-primary/10 bg-white p-5 sm:p-6 shadow-sm" aria-labelledby="habits-title">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between mb-4">
                <h2 id="habits-title" className="font-serif text-xl text-primary">Daily habits</h2>
                <p className="text-xs text-gray-500">
                    {earned} of {data.badges.length} habit badges · wallet ₹{data.walletInr} · steps sync from the Shakti app
                </p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {data.habits.map((h) => {
                    const pct = Math.min(100, Math.round((h.value / h.goal) * 100));
                    const step = h.kind === "water" ? 1 : h.kind === "mindful" ? 5 : 0;
                    return (
                        <div key={h.kind} className="rounded-xl border border-gray-100 p-4">
                            <div className="flex items-center justify-between gap-2">
                                <p className="font-semibold text-gray-800">
                                    <span aria-hidden="true">{h.icon}</span> {h.label}
                                </p>
                                {h.streak > 0 && <span className="text-xs text-secondary font-semibold">🔥 {h.streak} days</span>}
                            </div>
                            <p className="mt-1 text-sm text-gray-500">
                                {h.value.toLocaleString("en-IN")} / {h.goal.toLocaleString("en-IN")} {h.unit}
                            </p>
                            <div className="mt-2 h-2 rounded-full bg-gray-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={h.goal} aria-valuenow={h.value} aria-label={`${h.label} progress`}>
                                <div className={`h-full rounded-full ${h.done ? "bg-primary" : "bg-secondary"}`} style={{ width: `${pct}%` }} />
                            </div>
                            {step > 0 ? (
                                <div className="mt-3 flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() => save(h.kind, h.value - step)}
                                        disabled={busy === h.kind || h.value === 0}
                                        className="h-9 w-9 rounded-full border border-gray-200 text-primary disabled:opacity-40"
                                        aria-label={`Decrease ${h.label}`}
                                    >
                                        −
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => save(h.kind, h.value + step)}
                                        disabled={busy === h.kind}
                                        className="h-9 w-9 rounded-full bg-primary text-white disabled:opacity-40"
                                        aria-label={`Increase ${h.label}`}
                                    >
                                        +
                                    </button>
                                </div>
                            ) : (
                                <p className="mt-3 text-xs text-gray-400">
                                    {h.source && h.source !== "manual" ? "Synced from your phone" : "Connect Apple Health or Health Connect in the app"}
                                </p>
                            )}
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
