"use client";

import { ReactNode, useEffect } from "react";
import { Button } from "@/components/admin/ui";

/**
 * Shared pieces for the promo dashboard. Kept separate from the page so the
 * campaign form, the campaign detail panel and the list all render money and
 * dates the same way — a receipt, an export and this screen disagreeing about
 * ₹499 is exactly what an admin would notice first.
 */

export type { CampaignView, RedemptionView } from "@/lib/promo-admin";

export function money(n: number | null | undefined, currency = "INR"): string {
    if (n == null) return "—";
    const symbol = currency === "USD" ? "$" : "₹";
    return `${symbol}${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** "12 Dec 2026, 4:30 pm" in the admin's own timezone; the DB stores UTC. */
export function when(iso: string | null | undefined): string {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("en-IN", {
        day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
    });
}

/** `null` limit means unlimited, which reads as "no cap", never as "0 left". */
export function usageLabel(redeemed: number, limit: number | null, holds: number): string {
    if (limit == null) return `${redeemed} used · no cap`;
    const left = Math.max(0, limit - redeemed - holds);
    return `${redeemed}/${limit} used${holds ? ` · ${holds} held` : ""} · ${left} left`;
}

/** Modal shell matching EntityFormModal's overlay, so promo dialogs feel native. */
export function Modal({
    title, subtitle, onClose, children, footer, wide = false,
}: {
    title: string;
    subtitle?: string;
    onClose: () => void;
    children: ReactNode;
    footer?: ReactNode;
    wide?: boolean;
}) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 overflow-y-auto animate-fade-in"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            <div
                className={`bg-surface border border-hairline rounded-card shadow-overlay w-full ${wide ? "max-w-4xl" : "max-w-2xl"} my-4 animate-slide-up`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-hairline sticky top-0 bg-surface z-10 rounded-t-card">
                    <div className="min-w-0">
                        <h3 className="font-semibold text-lg text-ink">{title}</h3>
                        {subtitle && <p className="text-xs text-ink-subtle mt-0.5">{subtitle}</p>}
                    </div>
                    <button
                        onClick={onClose}
                        aria-label="Close"
                        className="p-1.5 -mr-1.5 rounded-full text-ink-subtle hover:bg-black/[0.04] hover:text-ink-muted transition-colors"
                    >
                        ✕
                    </button>
                </div>
                {children}
                {footer && (
                    <div className="flex flex-wrap justify-end gap-2 px-6 py-4 border-t border-hairline sticky bottom-0 bg-surface rounded-b-card">
                        <Button variant="secondary" shape="pill" onClick={onClose}>Close</Button>
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );
}

export function Field({
    label, hint, htmlFor, children,
}: {
    label: string;
    hint?: string;
    htmlFor?: string;
    children: ReactNode;
}) {
    return (
        <div>
            <label htmlFor={htmlFor} className="block text-xs font-semibold text-ink-subtle uppercase tracking-wider mb-1">
                {label}
            </label>
            {children}
            {hint && <p className="text-[11px] text-ink-subtle mt-1">{hint}</p>}
        </div>
    );
}

export const inputClass =
    "w-full px-3 py-2 rounded-control border border-hairline text-sm bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/40 transition";

/** Multi-value toggle rendered as pills — EntityFormModal has no multi-select field. */
export function ChipToggle<T extends string>({
    options, value, onChange, ariaLabel,
}: {
    options: { label: string; value: T }[];
    value: T[];
    onChange: (next: T[]) => void;
    ariaLabel: string;
}) {
    const toggle = (v: T) =>
        onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
    return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={ariaLabel}>
            {options.map((o) => {
                const on = value.includes(o.value);
                return (
                    <button
                        key={o.value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(o.value)}
                        className={`text-xs px-2.5 py-1.5 rounded-full border transition-colors ${
                            on
                                ? "bg-brand/10 border-brand/40 text-brand font-semibold"
                                : "bg-surface border-hairline text-ink-muted hover:border-brand/30"
                        }`}
                    >
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}
