"use client";

import { useState } from "react";
import { TIMEZONE_LABELS, type EverydayBatch, type TimeZoneKey } from "@/lib/batch-schedule";

const TZ_KEYS: TimeZoneKey[] = ["IST", "LONDON", "EUROPE", "SYDNEY", "BRISBANE", "EST", "PST"];

export default function BatchSelectionCard({
    selectedBatch,
    batches,
    batchError,
    supportsBatchSelection,
    loading,
    selectedTz,
    onTimeZoneChange,
    onSelectBatch,
}: {
    selectedBatch: EverydayBatch | null;
    batches: EverydayBatch[];
    batchError: string | null;
    supportsBatchSelection: boolean;
    loading: boolean;
    selectedTz: TimeZoneKey;
    onTimeZoneChange: (tz: TimeZoneKey) => void;
    onSelectBatch: (batchId: string) => void;
}) {
    const [changing, setChanging] = useState(false);

    if (!supportsBatchSelection && !batchError) return null;

    if (loading) {
        return (
            <div className="mb-6 p-4 rounded-lg border border-gray-200 bg-gray-50 text-xs text-gray-500">
                Loading batch schedule…
            </div>
        );
    }

    const slot = selectedBatch ? selectedBatch.schedule[selectedTz] : null;
    const showSelector = batches.length > 0 && (changing || Boolean(batchError) || !selectedBatch);

    return (
        <div
            data-testid="checkout-batch-card"
            className="mb-6 p-4 rounded-lg border border-primary/20 bg-accent/25 text-left"
        >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-bold uppercase tracking-widest text-secondary">
                    {selectedBatch ? "Selected Batch" : "Preferred Batch"}
                </span>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Schedule time zone">
                    {TZ_KEYS.map((tz) => (
                        <button
                            key={tz}
                            type="button"
                            aria-pressed={selectedTz === tz}
                            onClick={() => onTimeZoneChange(tz)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider transition-colors ${
                                selectedTz === tz
                                    ? "bg-primary text-white"
                                    : "bg-white text-text/70 border border-gray-200 hover:border-secondary"
                            }`}
                        >
                            {TIMEZONE_LABELS[tz].shortLabel}
                        </button>
                    ))}
                </div>
            </div>

            {batchError && (
                <div
                    role="alert"
                    className="mb-3 p-3 rounded border border-red-200 bg-red-50 text-xs text-red-700"
                >
                    {batchError}
                </div>
            )}

            {selectedBatch && slot && (
                <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                        <div>
                            <p className="font-serif text-base font-bold text-primary">
                                {selectedBatch.name}
                            </p>
                            {selectedBatch.teacherName && (
                                <p className="text-xs text-text/75">
                                    Instructor: <span className="font-semibold">{selectedBatch.teacherName}</span>
                                </p>
                            )}
                        </div>
                        {batches.length > 0 && !changing && (
                            <button
                                type="button"
                                onClick={() => setChanging(true)}
                                className="text-xs font-bold uppercase tracking-wider text-secondary underline hover:text-primary shrink-0"
                            >
                                Change batch
                            </button>
                        )}
                    </div>
                    <p className="text-xs font-semibold text-gray-800">
                        {slot.daysLabel} · {slot.time} ({slot.tzShort})
                    </p>
                    <p className="text-[11px] text-text/60">
                        {TIMEZONE_LABELS[selectedTz].region} ({slot.tzLong}) · {selectedBatch.durationMin} min live on Google Meet
                    </p>
                </div>
            )}

            {showSelector && (
                <div className={selectedBatch ? "mt-3 pt-3 border-t border-primary/15" : ""}>
                    <label
                        htmlFor="checkout-batch-select"
                        className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                    >
                        {batchError
                            ? "Choose another active batch"
                            : selectedBatch
                                ? "Switch batch"
                                : "Choose your batch (optional)"}
                    </label>
                    <select
                        id="checkout-batch-select"
                        value={selectedBatch?.id ?? ""}
                        onChange={(e) => {
                            onSelectBatch(e.target.value);
                            setChanging(false);
                        }}
                        className="w-full px-3 py-2 border border-gray-300 rounded bg-white text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/30"
                    >
                        <option value="">
                            {selectedBatch ? "Choose batch later after checkout" : "Select a live batch…"}
                        </option>
                        {batches.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.name} — {b.schedule[selectedTz].daysLabel} · {b.schedule[selectedTz].time}
                                {b.teacherName ? ` (${b.teacherName})` : ""}
                            </option>
                        ))}
                    </select>
                </div>
            )}
        </div>
    );
}
