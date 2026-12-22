"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useToast } from "@/components/admin/Toast";
import { PageHeader, PageLoading, ErrorState, Card, Badge } from "@/components/ui";
import type { ClassView, ClassesResponse, ClassAccessInfo } from "@/types/class";
import { formatDashboardClassTime, isDashboardClassOpen, splitDashboardClasses } from "@/lib/class-dashboard";
import { useClassDashboardClock } from "@/lib/use-class-dashboard-clock";

export default function ClassesPage() {
    const { showToast } = useToast();
    const { now, timeZone } = useClassDashboardClock();
    const [data, setData] = useState<ClassesResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [joiningId, setJoiningId] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/classes");
            if (!res.ok) throw new Error("Failed to load classes");
            setData(await res.json());
            setLoadError(null);
        } catch (error) {
            console.error("Failed to load classes:", error);
            setLoadError("Could not load your classes.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const join = async (cls: ClassView) => {
        setJoiningId(cls.id);
        try {
            const res = await fetch(`/api/classes/${cls.id}/join`, { method: "POST" });
            const body = await res.json();
            if (res.ok && body.meetingLink) {
                window.open(body.meetingLink, "_blank", "noopener,noreferrer");
            } else {
                showToast("error", body.error || "Could not join the class.");
            }
        } catch {
            showToast("error", "Could not join the class. Please try again.");
        } finally {
            setJoiningId(null);
        }
    };

    if (loading || !now) return <PageLoading title="My Classes" />;
    if (loadError && !data) return <ErrorState message={loadError} onRetry={load} />;

    const { today, upcoming } = data ? splitDashboardClasses(data, now, timeZone) : { today: [], upcoming: [] };

    return (
        <div>
            <PageHeader title="My Classes" subtitle="Your live group-class schedule, in your device’s time zone." />

            {!data ? null : !data.access.ok ? (
                <AccessNotice access={data.access} />
            ) : (
                <>
                    {data.access.ok && data.access.sessionBalance && (
                        <Card padded className="mb-6 flex items-center justify-between gap-4">
                            <div>
                                <div className="text-2xl font-bold text-gray-800">
                                    {data.access.sessionBalance.remaining}
                                    <span className="text-gray-400 text-lg"> / {data.access.sessionBalance.perCycle}</span>
                                </div>
                                <div className="text-sm text-gray-500">sessions left this cycle</div>
                            </div>
                            <div className="text-xs text-gray-400 text-right">
                                Refreshes<br />
                                {new Date(data.access.sessionBalance.cycleEnd).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}
                            </div>
                        </Card>
                    )}

                    {data.access.ok && data.access.starter && (
                        <Card padded className="mb-6 flex items-center justify-between gap-4">
                            <div>
                                <div className="text-2xl font-bold text-gray-800">
                                    {Math.max(0, data.access.starter.limit - data.access.starter.used)}
                                    <span className="text-gray-400 text-lg"> / {data.access.starter.limit}</span>
                                </div>
                                <div className="text-sm text-gray-500">live classes left this week</div>
                            </div>
                            <div className="text-xs text-gray-400 text-right">
                                Starter plan<br />
                                Resets every Monday
                            </div>
                        </Card>
                    )}

                    <section className="mb-8">
                        <h2 className="text-xs font-bold uppercase tracking-widest text-gray-400 mb-3">Today or open now</h2>
                        {today.length === 0 ? (
                            <Card padded className="text-sm text-gray-500">No class scheduled for today.</Card>
                        ) : (
                            <div className="space-y-3">
                                {today.map((cls) => {
                                    const joinable = isDashboardClassOpen(cls, now);
                                    return (
                                        <Card key={cls.id} padded className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-bold text-gray-800">{cls.batchName}</span>
                                                    {joinable && <Badge tone="green">Open now</Badge>}
                                                    {cls.isSubstitute && <Badge tone="amber">Substitute: {cls.teacher}</Badge>}
                                                    {cls.attended && <Badge tone="blue">Checked in</Badge>}
                                                </div>
                                                <div className="text-sm text-gray-500 mt-0.5">
                                                    {formatDashboardClassTime(cls.startsAt, timeZone)} · {cls.teacher}
                                                    {timeZone !== "Asia/Kolkata" && <div>{formatDashboardClassTime(cls.startsAt, "Asia/Kolkata")}</div>}
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => join(cls)}
                                                disabled={!joinable || joiningId === cls.id}
                                                className={`px-5 py-2.5 rounded-full text-sm font-semibold transition-colors whitespace-nowrap ${
                                                    joinable ? "bg-primary text-white hover:bg-primary/90" : "bg-gray-100 text-gray-400 cursor-not-allowed"
                                                }`}
                                            >
                                                {joiningId === cls.id ? "Opening…" : joinable ? (cls.attended ? "Re-join Class" : "Join Google Meet") : now < Date.parse(cls.joinOpensAt) ? "Opens near start time" : "Not open"}
                                            </button>
                                        </Card>
                                    );
                                })}
                            </div>
                        )}
                    </section>

                    <section>
                        <h2 className="text-xs font-bold uppercase tracking-widest text-gray-400 mb-3">Upcoming</h2>
                        {upcoming.length === 0 ? (
                            <Card padded className="text-sm text-gray-500">Nothing scheduled in the next week yet.</Card>
                        ) : (
                            <Card className="divide-y divide-gray-50">
                                {upcoming.map((cls) => (
                                    <div key={cls.id} className="px-5 py-3.5 flex justify-between items-center gap-4">
                                        <div className="text-sm">
                                            <span className="font-semibold text-gray-700">{formatDashboardClassTime(cls.startsAt, timeZone)}</span>
                                            {timeZone !== "Asia/Kolkata" && <div className="text-gray-500">{formatDashboardClassTime(cls.startsAt, "Asia/Kolkata")}</div>}
                                        </div>
                                        <div className="text-sm text-gray-500">{cls.batchName}</div>
                                    </div>
                                ))}
                            </Card>
                        )}
                    </section>
                </>
            )}
        </div>
    );
}

function AccessNotice({ access }: { access: Extract<ClassAccessInfo, { ok: false }> }) {
    if (access.outOfSessions) {
        return (
            <Card padded className="text-center py-12">
                <div className="text-5xl mb-3">⏳</div>
                <h2 className="font-serif text-2xl text-gray-800 mb-2">No sessions left this cycle</h2>
                <p className="text-gray-500 mb-6 max-w-md mx-auto">{access.reason}</p>
                <Link
                    href="/dashboard/support"
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-secondary text-white text-sm font-semibold hover:bg-primary transition-colors"
                >
                    Ask about an extra session
                </Link>
            </Card>
        );
    }
    return (
        <Card padded className="text-center py-12">
            <div className="text-5xl mb-3">{access.paywall ? "🔒" : "🧘"}</div>
            <h2 className="font-serif text-2xl text-gray-800 mb-2">
                {access.paywall ? "Membership required" : "1:1 sessions"}
            </h2>
            <p className="text-gray-500 mb-6 max-w-md mx-auto">{access.reason}</p>
            <Link
                href={access.paywall ? "/programs" : "/dashboard/therapy/schedule"}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-secondary text-white text-sm font-semibold hover:bg-primary transition-colors"
            >
                {access.paywall ? "View plans" : "Book a session"}
            </Link>
        </Card>
    );
}
