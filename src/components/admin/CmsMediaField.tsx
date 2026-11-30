"use client";

import { useRef, useState } from "react";
import { labelClass } from "@/components/admin/ui";
import { useToast } from "@/components/admin/Toast";
import { LuUpload, LuRotateCcw } from "react-icons/lu";

/**
 * Image / video picker for a CMS section. Uploads through the existing admin
 * content endpoints (stored in MinIO under content/, served by /api/media) and
 * hands the resulting /api/media/... path back to the page form. "Reset" clears
 * the value so the page falls back to the bundled default image.
 */
export default function CmsMediaField({
    label,
    hint,
    kind,
    value,
    onChange,
}: {
    label: string;
    hint?: string;
    kind: "image" | "video";
    value: string;
    onChange: (value: string) => void;
}) {
    const { showToast } = useToast();
    const inputRef = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);

    const upload = async (file: File) => {
        setUploading(true);
        try {
            const fd = new FormData();
            fd.append("kind", "content");
            fd.append("file", file);
            const res = await fetch(`/api/admin/content/${kind}`, { method: "POST", body: fd });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.error || "Upload failed");
            onChange(json.url as string);
            showToast("success", `${kind === "image" ? "Image" : "Video"} uploaded — remember to save the page.`);
        } catch (err) {
            showToast("error", err instanceof Error ? err.message : "Upload failed");
        } finally {
            setUploading(false);
            if (inputRef.current) inputRef.current.value = "";
        }
    };

    return (
        <div>
            <label className={labelClass}>{label}</label>
            {hint && <p className="text-[11px] text-ink-subtle -mt-0.5 mb-2">{hint}</p>}
            <div className="flex flex-col sm:flex-row gap-3 items-start">
                <div className="w-full sm:w-48 aspect-video rounded-control overflow-hidden border border-border-default bg-surface-subtle shrink-0 flex items-center justify-center">
                    {value ? (
                        kind === "image" ? (
                            // eslint-disable-next-line @next/next/no-img-element -- admin preview of an arbitrary uploaded path
                            <img src={value} alt="" className="w-full h-full object-cover" />
                        ) : (
                            <video src={value} className="w-full h-full object-cover" muted playsInline controls />
                        )
                    ) : (
                        <span className="text-[11px] text-ink-subtle px-2 text-center">Using the default {kind}</span>
                    )}
                </div>
                <div className="flex flex-col gap-2 min-w-0 w-full">
                    <input
                        type="text"
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        placeholder="Upload a file, or leave blank for the default"
                        className="w-full px-3.5 py-2 text-xs font-mono rounded-control border border-border-default bg-surface-base focus:border-brand focus:outline-none"
                    />
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => inputRef.current?.click()}
                            disabled={uploading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-primary text-white text-xs font-semibold hover:bg-primary/90 disabled:opacity-50"
                        >
                            <LuUpload className="text-sm" />
                            {uploading ? "Uploading…" : `Upload ${kind}`}
                        </button>
                        {value && (
                            <button
                                type="button"
                                onClick={() => onChange("")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control border border-border-default text-xs font-semibold text-ink-muted hover:bg-surface-elevated"
                            >
                                <LuRotateCcw className="text-sm" />
                                Reset to default
                            </button>
                        )}
                    </div>
                    <input
                        ref={inputRef}
                        type="file"
                        accept={kind === "image" ? "image/jpeg,image/png,image/webp" : "video/mp4,video/webm,video/quicktime"}
                        className="hidden"
                        onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) upload(f);
                        }}
                    />
                </div>
            </div>
        </div>
    );
}
