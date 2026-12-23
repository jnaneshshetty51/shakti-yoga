"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import DTable from "@/components/admin/DTable";
import EntityFormModal, { type EntityValues, type FieldDef } from "@/components/admin/EntityFormModal";
import { PageHeader, PageLoading, Tabs, Badge, TableActions, ActionButton, useConfirmDialog } from "@/components/admin/ui";
import { useToast } from "@/components/admin/Toast";
import { AdminScheduleContent } from "@/app/admin/schedule/page";

export type ClassBatch = {
    id: string;
    name: string;
    time: string;
    timeSlot: string;
    durationMin: number;
    days: string[];
    daysOfWeek: string;
    planType: string;
    teacher: string;
    teacherId: string;
    meetingLink: string;
    capacity?: number | string;
    active: boolean;
    generatedCount?: number;
    expectedCount?: number;
    generationStatus?: "generated" | "pending" | "inactive";
};

type GenerationBanner = {
    batchId: string;
    batchName: string;
    status: "generated" | "pending" | "failed" | "skipped";
    message: string;
};

type Teacher = { id: string; name: string };

// Yoga Therapy is strictly 1:1 (Booking), so it is not a group-class plan.
const PLAN_OPTIONS = [
    { label: "Everyday Yoga", value: "EVERYDAY_YOGA" },
    { label: "Trial", value: "TRIAL" },
];

const DAYS_OF_WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function AdminClassesContent({ embedded = false }: { embedded?: boolean } = {}) {
    const { showToast } = useToast();
    const { confirm, dialog } = useConfirmDialog();
    const [batches, setBatches] = useState<ClassBatch[]>([]);
    const [teachers, setTeachers] = useState<Teacher[]>([]);
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState<ClassBatch | null>(null);
    const [creating, setCreating] = useState(false);
    const [selectedDay, setSelectedDay] = useState<string | null>(null);
    const [generationBanner, setGenerationBanner] = useState<GenerationBanner | null>(null);
    const [retryingBatchId, setRetryingBatchId] = useState<string | null>(null);

    const fetchBatches = useCallback(async () => {
        try {
            const response = await fetch('/api/admin/classes');
            if (response.ok) {
                const data = await response.json();
                setBatches(data.batches || []);
                setTeachers(data.teachers || []);
            }
        } catch (error) {
            console.error('Failed to fetch classes:', error);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchBatches();
    }, [fetchBatches]);

    const filterConfigs = useMemo(() => [
        {
            key: "teacherId",
            label: "Teacher",
            options: teachers.map(t => ({ label: t.name, value: t.id })),
        },
        {
            key: "active",
            label: "Status",
            options: [
                { label: "Active", value: "true" },
                { label: "Inactive", value: "false" },
            ],
        },
        {
            key: "planType",
            label: "Plan",
            options: PLAN_OPTIONS,
        },
    ], [teachers]);

    const filteredBatches = useMemo(() => {
        if (!selectedDay) return batches;
        return batches.filter(b => b.days && b.days.includes(selectedDay));
    }, [batches, selectedDay]);

    const columns = [
        { header: "Batch Name", accessor: "name" as keyof ClassBatch, className: "font-bold text-gray-800" },
        { header: "Time", accessor: "time" as keyof ClassBatch },
        {
            header: "Days",
            accessor: (batch: ClassBatch) => (
                <div className="flex gap-1 flex-wrap">
                    {batch.days.map(d => (
                        <span key={d} className="px-1.5 py-0.5 bg-gray-100 rounded-md text-[10px] uppercase text-gray-500 font-medium">{d}</span>
                    ))}
                </div>
            )
        },
        { header: "Teacher", accessor: "teacher" as keyof ClassBatch },
        {
            header: "Status",
            accessor: (batch: ClassBatch) => (
                <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={batch.active ? "green" : "gray"}>{batch.active ? "Active" : "Inactive"}</Badge>
                    {batch.generationStatus === "generated" && (
                        <Badge tone="green">Schedule ready ({batch.generatedCount}/{batch.expectedCount})</Badge>
                    )}
                    {batch.generationStatus === "pending" && (
                        <Badge tone="amber">Schedule pending ({batch.generatedCount}/{batch.expectedCount})</Badge>
                    )}
                </div>
            )
        },
    ];

    const fields: FieldDef[] = [
        { name: "name", label: "Batch Name", required: true },
        { name: "timeSlot", label: "Time Slot (IST)", required: true, placeholder: "06:00 AM" },
        { name: "durationMin", label: "Duration (minutes)", type: "number", placeholder: "60" },
        { name: "daysOfWeek", label: "Days (comma separated or range)", required: true, placeholder: "Mon-Fri or Mon,Wed,Fri" },
        { name: "planType", label: "Plan", type: "select", required: true, options: PLAN_OPTIONS },
        {
            name: "teacherId", label: "Teacher", type: "select", required: true,
            options: teachers.map(t => ({ label: t.name, value: t.id })),
        },
        { name: "meetingLink", label: "Default Google Meet Link", placeholder: "https://meet.google.com/…" },
        { name: "capacity", label: "Capacity (blank = unlimited)", type: "number" },
        { name: "active", label: "Active", type: "checkbox" },
    ];

    const retryGeneration = async (batchId: string, batchName: string) => {
        setRetryingBatchId(batchId);
        try {
            const res = await fetch(`/api/admin/classes/${batchId}/generate`, { method: 'POST' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.generation?.status === 'failed') {
                const msg = data.error || data.generation?.error || 'Could not generate class occurrences.';
                setGenerationBanner({ batchId, batchName, status: 'failed', message: msg });
                showToast('error', msg);
            } else {
                const g = data.generation;
                const msg = g?.status === 'skipped'
                    ? g.reason || 'Batch is inactive.'
                    : `Generated ${g?.created ?? 0} missing class(es) (${g?.totalInWindow ?? 0} scheduled in next 7 days).`;
                setGenerationBanner({ batchId, batchName, status: g?.status || 'generated', message: msg });
                showToast('success', msg);
                fetchBatches();
            }
        } catch {
            const msg = 'Network error while retrying class generation. Batch settings remain saved.';
            setGenerationBanner({ batchId, batchName, status: 'failed', message: msg });
            showToast('error', msg);
        } finally {
            setRetryingBatchId(null);
        }
    };

    const save = async (values: EntityValues, id?: string) => {
        const res = await fetch('/api/admin/classes', {
            method: id ? 'PATCH' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...values, id }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || 'Save failed');
        }
        const batchId = data.batch?.id || id || '';
        const batchName = String(values.name || 'Batch');
        const gen = data.generation as { status?: string; created?: number; totalInWindow?: number; error?: string } | undefined;

        setEditing(null);
        setCreating(false);

        if (gen?.status === 'failed') {
            const msg = gen.error || 'Batch saved, but upcoming class generation failed.';
            setGenerationBanner({ batchId, batchName, status: 'failed', message: msg });
            showToast('error', msg);
        } else if (gen?.status === 'generated') {
            const msg = `Batch saved and ${gen.created ?? 0} new occurrence(s) generated (${gen.totalInWindow ?? 0} total in window).`;
            setGenerationBanner({ batchId, batchName, status: 'generated', message: msg });
            showToast('success', msg);
        } else if (gen?.status === 'skipped') {
            const msg = 'Batch saved as inactive (no classes generated).';
            setGenerationBanner({ batchId, batchName, status: 'skipped', message: msg });
            showToast('success', msg);
        } else {
            showToast('success', 'Batch saved.');
        }

        fetchBatches();
    };

    const handleDelete = async (batch: ClassBatch) => {
        const ok = await confirm({
            title: `Delete "${batch.name}"?`,
            message: "Its scheduled instances are removed too.",
            confirmLabel: "Delete",
            tone: "danger",
        });
        if (!ok) return;
        const res = await fetch(`/api/admin/classes?id=${batch.id}`, { method: 'DELETE' });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            showToast("error", data.error || "Could not delete class batch.");
            return;
        }
        showToast("success", "Class batch deleted.");
        fetchBatches();
    };

    if (loading) return <PageLoading title="Class Batches" />;

    return (
        <div>
            {dialog}
            {!embedded && (
                <PageHeader title="Class Batches" subtitle="Master recurring class batches, timings, teacher assignments, and default Google Meet links.">
                    <a
                        href="/admin/schedule"
                        className="px-3 py-1.5 text-xs font-semibold rounded-control border border-hairline bg-surface hover:bg-surface-hover text-ink transition-colors"
                    >
                        View Live Schedule &amp; Attendance →
                    </a>
                </PageHeader>
            )}

            {/* Day filter pills */}
            {generationBanner && (
                <div
                    role={generationBanner.status === "failed" ? "alert" : "status"}
                    className={`mb-4 p-4 rounded-control border flex flex-wrap items-center justify-between gap-3 text-sm ${
                        generationBanner.status === "failed"
                            ? "bg-red-50 border-red-200 text-red-800"
                            : generationBanner.status === "pending"
                              ? "bg-amber-50 border-amber-200 text-amber-800"
                              : "bg-emerald-50 border-emerald-200 text-emerald-800"
                    }`}
                >
                    <div>
                        <span className="font-semibold">{generationBanner.batchName}:</span>{" "}
                        {generationBanner.message}
                    </div>
                    <div className="flex items-center gap-2">
                        {(generationBanner.status === "failed" || generationBanner.status === "pending") && generationBanner.batchId && (
                            <ActionButton
                                onClick={() => retryGeneration(generationBanner.batchId, generationBanner.batchName)}
                                disabled={retryingBatchId === generationBanner.batchId}
                            >
                                {retryingBatchId === generationBanner.batchId ? "Retrying…" : "Retry generation"}
                            </ActionButton>
                        )}
                        <button
                            type="button"
                            onClick={() => setGenerationBanner(null)}
                            className="text-xs underline opacity-70 hover:opacity-100"
                        >
                            Dismiss
                        </button>
                    </div>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mb-4">
                <span className="text-xs font-bold uppercase tracking-wider text-ink-subtle mr-1">Filter by Day:</span>
                <button
                    type="button"
                    onClick={() => setSelectedDay(null)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-all border cursor-pointer ${
                        selectedDay === null
                            ? "bg-brand text-white border-brand shadow-sm"
                            : "bg-surface text-ink-muted border-hairline hover:bg-surface-hover hover:text-ink"
                    }`}
                >
                    All Days ({batches.length})
                </button>
                {DAYS_OF_WEEK.map((day) => {
                    const count = batches.filter(b => b.days && b.days.includes(day)).length;
                    const isSelected = selectedDay === day;
                    return (
                        <button
                            key={day}
                            type="button"
                            onClick={() => setSelectedDay(isSelected ? null : day)}
                            className={`px-3 py-1 rounded-full text-xs font-semibold transition-all border cursor-pointer ${
                                isSelected
                                    ? "bg-brand text-white border-brand shadow-sm ring-2 ring-brand/30"
                                    : "bg-surface text-ink-muted border-hairline hover:bg-surface-hover hover:text-ink"
                            }`}
                        >
                            {day} {count > 0 && <span className={`ml-1 text-[10px] ${isSelected ? "text-white/80" : "text-gray-400"}`}>({count})</span>}
                        </button>
                    );
                })}
            </div>

            <DTable
                data={filteredBatches}
                columns={columns}
                filters={filterConfigs}
                title={selectedDay ? `Recurring Batches (${selectedDay})` : "Recurring Batches"}
                onCreate={() => setCreating(true)}
                actions={(batch) => (
                    <TableActions>
                        {batch.generationStatus === "pending" && (
                            <ActionButton
                                onClick={() => retryGeneration(batch.id, batch.name)}
                                disabled={retryingBatchId === batch.id}
                            >
                                {retryingBatchId === batch.id ? "Generating…" : "Generate classes"}
                            </ActionButton>
                        )}
                        <ActionButton onClick={() => setEditing(batch)}>Edit</ActionButton>
                        <ActionButton tone="danger" onClick={() => handleDelete(batch)}>Delete</ActionButton>
                    </TableActions>
                )}
            />

            {creating && (
                <EntityFormModal
                    title="New Class Batch"
                    submitLabel="Create"
                    fields={fields}
                    initial={{ active: true, durationMin: 60 }}
                    onCancel={() => setCreating(false)}
                    onSubmit={(v) => save(v)}
                />
            )}

            {editing && (
                <EntityFormModal
                    title={`Edit ${editing.name}`}
                    fields={fields}
                    initial={{
                        name: editing.name,
                        timeSlot: editing.timeSlot,
                        durationMin: editing.durationMin,
                        daysOfWeek: editing.daysOfWeek,
                        planType: editing.planType,
                        teacherId: editing.teacherId,
                        meetingLink: editing.meetingLink,
                        capacity: editing.capacity ?? "",
                        active: editing.active,
                    }}
                    onCancel={() => setEditing(null)}
                    onSubmit={(v) => save(v, editing.id)}
                />
            )}
        </div>
    );
}

type TabKey = "schedule" | "batches";
const TABS: { key: TabKey; label: string }[] = [
    { key: "schedule", label: "Schedule" },
    { key: "batches", label: "Batches" },
];

/**
 * Classes & Schedule hub — the daily/weekly operational calendar (with
 * attendance check-in) and the master recurring batches that generate it.
 */
function ClassesHub() {
    const tabParam = useSearchParams().get("tab") as TabKey | null;
    const [tab, setTab] = useState<TabKey>(tabParam && TABS.some((t) => t.key === tabParam) ? tabParam : "schedule");

    return (
        <div>
            <PageHeader title="Classes & Schedule" subtitle="The Everyday Yoga operational calendar — recurring batches and daily instances." />

            <div className="mb-6">
                <Tabs active={tab} onChange={(k) => setTab(k as TabKey)} tabs={TABS} />
            </div>

            {tab === "schedule" && <AdminScheduleContent embedded />}
            {tab === "batches" && <AdminClassesContent embedded />}
        </div>
    );
}

export default function AdminClassesPage() {
    return (
        <Suspense fallback={<PageLoading title="Classes & Schedule" />}>
            <ClassesHub />
        </Suspense>
    );
}
