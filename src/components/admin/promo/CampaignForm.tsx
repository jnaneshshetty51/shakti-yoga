"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/admin/ui";
import { useToast } from "@/components/admin/Toast";
import { ChipToggle, Field, inputClass, Modal } from "./promo-ui";
import { PLAN_OPTIONS } from "@/lib/pricing";
import type { CampaignView } from "@/lib/promo-admin";

/**
 * Create / edit form for one promo campaign.
 *
 * Every number here is in MAJOR units (₹500) and goes out as such; the API converts
 * to paise and re-validates everything. Nothing on this screen is trusted as a rule —
 * `parseCampaignBody` owns what a legal campaign is, so a hand-crafted request gets
 * the same refusals this form would show.
 */

// Mirrors PROMO_SETTABLE_STATUSES in promo-admin. Re-declared rather than imported
// because that module pulls in Prisma, which has no business in a client bundle.
const SETTABLE_STATUS = [
    { value: "DRAFT", label: "Draft" },
    { value: "SCHEDULED", label: "Scheduled" },
    { value: "ACTIVE", label: "Active" },
    { value: "PAUSED", label: "Paused" },
    { value: "ARCHIVED", label: "Archived" },
];

type BatchOption = { id: string; name: string; planType: string; teacher: string; time: string; active: boolean };
type UserOption = { id: string; name: string; email: string };

type State = {
    campaignName: string;
    description: string;
    code: string;
    status: string;
    discountType: "PERCENT" | "FIXED";
    percent: string;
    amount: string;
    currency: string;
    maxDiscount: string;
    minPurchase: string;
    startsAt: string;
    expiresAt: string;
    usageLimit: string;
    perUserLimit: string;
    budget: string;
    planScope: "ALL" | "SELECTED";
    classScope: "ALL" | "SELECTED";
    customerScope: "ALL" | "NEW" | "EXISTING" | "SELECTED";
    trialScope: "ANY" | "TRIAL_STARTED" | "TRIAL_NOT_STARTED";
    firstPurchaseOnly: boolean;
    allowStacking: boolean;
    restoreOnRefund: boolean;
    planKeys: string[];
    batchIds: string[];
    users: UserOption[];
};

const EMPTY: State = {
    campaignName: "", description: "", code: "", status: "DRAFT",
    discountType: "PERCENT", percent: "10", amount: "", currency: "INR",
    maxDiscount: "", minPurchase: "", startsAt: "", expiresAt: "",
    usageLimit: "", perUserLimit: "1", budget: "",
    planScope: "ALL", classScope: "ALL", customerScope: "ALL", trialScope: "ANY",
    firstPurchaseOnly: false, allowStacking: false, restoreOnRefund: false,
    planKeys: [], batchIds: [], users: [],
};

const num = (n: number | null) => (n == null ? "" : String(n));

function toLocalInput(iso: string | null): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (v: number) => String(v).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(v: string): string | null {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function initialState(c: CampaignView | null): State {
    if (!c) return EMPTY;
    return {
        campaignName: c.campaignName,
        description: c.description ?? "",
        code: c.code,
        status: c.status,
        discountType: c.discountType === "FIXED" ? "FIXED" : "PERCENT",
        percent: num(c.percent),
        amount: num(c.amount),
        currency: c.currency,
        maxDiscount: num(c.maxDiscount),
        minPurchase: num(c.minPurchase),
        startsAt: toLocalInput(c.startsAt),
        expiresAt: toLocalInput(c.expiresAt),
        usageLimit: num(c.usageLimit),
        perUserLimit: num(c.perUserLimit),
        budget: num(c.budget),
        planScope: c.planScope === "SELECTED" ? "SELECTED" : "ALL",
        classScope: c.classScope === "SELECTED" ? "SELECTED" : "ALL",
        customerScope: c.customerScope as State["customerScope"],
        trialScope: c.trialScope as State["trialScope"],
        firstPurchaseOnly: c.firstPurchaseOnly,
        allowStacking: c.allowStacking,
        restoreOnRefund: c.restoreOnRefund,
        planKeys: c.planKeys,
        batchIds: c.batches.map((b) => b.id),
        users: c.customers,
    };
}

const checkClass = "h-4 w-4 accent-brand mt-0.5";

export default function CampaignForm({
    campaign, onClose, onSaved,
}: {
    campaign: CampaignView | null;
    onClose: () => void;
    onSaved: () => void;
}) {
    const { showToast } = useToast();
    const [form, setForm] = useState<State>(() => initialState(campaign));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [batches, setBatches] = useState<BatchOption[] | null>(null);
    const [batchQuery, setBatchQuery] = useState("");
    const [userQuery, setUserQuery] = useState("");
    const [userResults, setUserResults] = useState<UserOption[]>([]);

    const set = <K extends keyof State>(key: K, value: State[K]) => setForm((f) => ({ ...f, [key]: value }));
    const editing = !!campaign;
    // EXHAUSTED / EXPIRED are facts about the ledger and the clock, not choices. The
    // API refuses them on a write, so one showing here means "leave it as it is".
    const statusIsChoice = SETTABLE_STATUS.some((s) => s.value === form.status);
    // The API refuses a code or currency change once money has been charged under
    // them, so the form says so up front instead of letting the save fail.
    const locked = (campaign?.redeemedCount ?? 0) > 0;

    useEffect(() => {
        if (form.classScope !== "SELECTED" || batches) return;
        fetch("/api/admin/classes")
            .then((r) => (r.ok ? r.json() : { batches: [] }))
            .then((d) => setBatches(d.batches ?? []))
            .catch(() => setBatches([]));
    }, [form.classScope, batches]);

    const runUserSearch = useCallback(() => {
        const q = userQuery.trim();
        if (q.length < 2) {
            setUserResults([]);
            return;
        }
        fetch(`/api/admin/students/lookup?q=${encodeURIComponent(q)}&limit=10`)
            .then((r) => (r.ok ? r.json() : { students: [] }))
            .then((d) => setUserResults((d.students ?? []).map((s: UserOption) => ({ id: s.id, name: s.name, email: s.email }))))
            .catch(() => setUserResults([]));
    }, [userQuery]);

    useEffect(() => {
        if (form.customerScope !== "SELECTED") return;
        const t = setTimeout(runUserSearch, 300);
        return () => clearTimeout(t);
    }, [userQuery, form.customerScope, runUserSearch]);

    const visibleBatches = useMemo(() => {
        const q = batchQuery.trim().toLowerCase();
        const list = batches ?? [];
        return q ? list.filter((b) => `${b.name} ${b.planType} ${b.teacher}`.toLowerCase().includes(q)) : list;
    }, [batches, batchQuery]);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const body = {
            campaignName: form.campaignName.trim(),
            description: form.description.trim() || null,
            code: form.code.trim(),
            status: statusIsChoice ? form.status : null,
            discountType: form.discountType,
            percent: form.discountType === "PERCENT" ? Number(form.percent) : null,
            amount: form.discountType === "FIXED" ? Number(form.amount) : null,
            currency: form.currency,
            maxDiscount: form.maxDiscount === "" ? null : Number(form.maxDiscount),
            minPurchase: form.minPurchase === "" ? null : Number(form.minPurchase),
            startsAt: fromLocalInput(form.startsAt),
            expiresAt: fromLocalInput(form.expiresAt),
            usageLimit: form.usageLimit === "" ? null : Number(form.usageLimit),
            perUserLimit: form.perUserLimit === "" ? null : Number(form.perUserLimit),
            budget: form.budget === "" ? null : Number(form.budget),
            planScope: form.planScope,
            classScope: form.classScope,
            customerScope: form.customerScope,
            trialScope: form.trialScope,
            firstPurchaseOnly: form.firstPurchaseOnly,
            allowStacking: form.allowStacking,
            restoreOnRefund: form.restoreOnRefund,
            planKeys: form.planKeys,
            batchIds: form.batchIds,
            userIds: form.users.map((u) => u.id),
        };
        try {
            const res = await fetch(campaign ? `/api/admin/promo/${campaign.id}` : "/api/admin/promo", {
                method: campaign ? "PATCH" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Could not save this campaign.");
            const code = data.campaign?.code ?? form.code;
            showToast("success", campaign ? `${code} saved` : `Promo code ${code} created`);
            onSaved();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not save this campaign.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal
            title={editing ? `Edit ${campaign?.code}` : "New promo code"}
            subtitle={editing
                ? "Redemptions already recorded keep their own snapshot, so edits here only affect future checkouts."
                : "Leave the code blank to have a hard-to-guess one generated for you."}
            onClose={onClose}
            wide
        >
            <form onSubmit={submit} className="p-6 space-y-6">
                {error && (
                    <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-control text-sm">{error}</div>
                )}

                <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Campaign name" htmlFor="pc-name" hint="Internal label — shows in the dashboard and exports.">
                        <input id="pc-name" required className={inputClass} value={form.campaignName}
                            onChange={(e) => set("campaignName", e.target.value)} placeholder="New year — Everyday 20% off" />
                    </Field>
                    <Field label="Promo code" htmlFor="pc-code" hint="Case-insensitive. Letters, digits and dashes.">
                        <input id="pc-code" className={inputClass} value={form.code} disabled={locked}
                            onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="auto-generate" />
                        {locked && <p className="text-[11px] text-amber-700 mt-1">Code is locked while redemptions exist on record.</p>}
                    </Field>
                    <div className="sm:col-span-2">
                        <Field label="Description" htmlFor="pc-desc">
                            <textarea id="pc-desc" rows={2} className={inputClass} value={form.description}
                                onChange={(e) => set("description", e.target.value)}
                                placeholder="Who this is for, where it was posted, anything future-you needs to know." />
                        </Field>
                    </div>
                </section>

                <section>
                    <h4 className="text-sm font-semibold text-ink mb-3">Discount</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                        <Field label="Type">
                            <select className={inputClass} value={form.discountType}
                                onChange={(e) => set("discountType", e.target.value as State["discountType"])}>
                                <option value="PERCENT">Percentage</option>
                                <option value="FIXED">Fixed amount</option>
                            </select>
                        </Field>
                        {form.discountType === "PERCENT" ? (
                            <Field label="Percent off" htmlFor="pc-pct">
                                <input id="pc-pct" type="number" min={1} max={100} step={1} required className={inputClass}
                                    value={form.percent} onChange={(e) => set("percent", e.target.value)} />
                            </Field>
                        ) : (
                            <Field label="Amount off" htmlFor="pc-amt">
                                <input id="pc-amt" type="number" min={1} step="0.01" required className={inputClass}
                                    value={form.amount} onChange={(e) => set("amount", e.target.value)} />
                            </Field>
                        )}
                        <Field label="Currency" htmlFor="pc-cur">
                            <select id="pc-cur" className={inputClass} value={form.currency} disabled={locked}
                                onChange={(e) => set("currency", e.target.value)}>
                                <option value="INR">INR (₹)</option>
                                <option value="USD">USD ($)</option>
                            </select>
                        </Field>
                        <Field label="Cap per order" htmlFor="pc-cap" hint="Empty = no cap.">
                            <input id="pc-cap" type="number" min={0} step="0.01" className={inputClass}
                                value={form.maxDiscount} onChange={(e) => set("maxDiscount", e.target.value)} />
                        </Field>
                        <Field label="Minimum purchase" htmlFor="pc-min" hint="Gross price before the discount.">
                            <input id="pc-min" type="number" min={0} step="0.01" className={inputClass}
                                value={form.minPurchase} onChange={(e) => set("minPurchase", e.target.value)} />
                        </Field>
                        <Field label="Campaign budget" htmlFor="pc-budget" hint="Total discount value allowed. Empty = unlimited.">
                            <input id="pc-budget" type="number" min={0} step="0.01" className={inputClass}
                                value={form.budget} onChange={(e) => set("budget", e.target.value)} />
                        </Field>
                    </div>
                    <p className="text-[11px] text-ink-subtle mt-2">
                        A 100% discount is allowed and skips the payment gateway entirely — the order is confirmed for ₹0.
                    </p>
                </section>

                <section>
                    <h4 className="text-sm font-semibold text-ink mb-3">Limits &amp; window</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                        <Field label="Status" htmlFor="pc-status" hint={statusIsChoice ? undefined : "Set by the system — save it back as Active to reopen a slot."}>
                            <select id="pc-status" className={inputClass} value={form.status}
                                onChange={(e) => set("status", e.target.value)}>
                                {!statusIsChoice && <option value={form.status}>{form.status} (automatic)</option>}
                                {SETTABLE_STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                            </select>
                        </Field>
                        <Field label="Total redemptions" htmlFor="pc-use" hint="Empty = unlimited.">
                            <input id="pc-use" type="number" min={1} className={inputClass} value={form.usageLimit}
                                onChange={(e) => set("usageLimit", e.target.value)} />
                        </Field>
                        <Field label="Per customer" htmlFor="pc-per">
                            <input id="pc-per" type="number" min={1} className={inputClass} value={form.perUserLimit}
                                onChange={(e) => set("perUserLimit", e.target.value)} />
                        </Field>
                        <Field label="Starts" htmlFor="pc-start" hint="Empty = live as soon as it is active.">
                            <input id="pc-start" type="datetime-local" className={inputClass} value={form.startsAt}
                                onChange={(e) => set("startsAt", e.target.value)} />
                        </Field>
                        <Field label="Expires" htmlFor="pc-end" hint="Empty = never.">
                            <input id="pc-end" type="datetime-local" className={inputClass} value={form.expiresAt}
                                onChange={(e) => set("expiresAt", e.target.value)} />
                        </Field>
                    </div>
                    <p className="text-[11px] text-ink-subtle mt-2">
                        Times are shown in your timezone and stored as UTC. An expired or exhausted code stops working on its own.
                    </p>
                </section>

                <section>
                    <h4 className="text-sm font-semibold text-ink mb-3">Who it applies to</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Memberships">
                            <select className={inputClass} value={form.planScope}
                                onChange={(e) => set("planScope", e.target.value as State["planScope"])}>
                                <option value="ALL">All memberships</option>
                                <option value="SELECTED">Only these</option>
                            </select>
                        </Field>
                        <Field label="Customer eligibility">
                            <select className={inputClass} value={form.customerScope}
                                onChange={(e) => set("customerScope", e.target.value as State["customerScope"])}>
                                <option value="ALL">All customers</option>
                                <option value="NEW">New customers only</option>
                                <option value="EXISTING">Existing members only</option>
                                <option value="SELECTED">Specific customers</option>
                            </select>
                        </Field>
                        <Field label="Classes">
                            <select className={inputClass} value={form.classScope}
                                onChange={(e) => set("classScope", e.target.value as State["classScope"])}>
                                <option value="ALL">All classes</option>
                                <option value="SELECTED">Only these batches</option>
                            </select>
                        </Field>
                        <Field label="Trial status" hint="Never requires a trial — a paid checkout works either way.">
                            <select className={inputClass} value={form.trialScope}
                                onChange={(e) => set("trialScope", e.target.value as State["trialScope"])}>
                                <option value="ANY">Any</option>
                                <option value="TRIAL_STARTED">Has started a trial</option>
                                <option value="TRIAL_NOT_STARTED">Has never trialled</option>
                            </select>
                        </Field>
                    </div>

                    {form.planScope === "SELECTED" && (
                        <div className="mt-4">
                            <ChipToggle ariaLabel="Applicable memberships" options={PLAN_OPTIONS}
                                value={form.planKeys} onChange={(planKeys) => set("planKeys", planKeys)} />
                            {!form.planKeys.length && <p className="text-[11px] text-red-600 mt-1">Pick at least one membership.</p>}
                        </div>
                    )}

                    {form.classScope === "SELECTED" && (
                        <div className="mt-4">
                            <input className={inputClass} placeholder="Filter batches…" value={batchQuery}
                                onChange={(e) => setBatchQuery(e.target.value)} aria-label="Filter batches" />
                            <div className="mt-2 max-h-52 overflow-y-auto border border-hairline rounded-control divide-y divide-hairline">
                                {!batches && <div className="px-3 py-2 text-sm text-ink-subtle">Loading batches…</div>}
                                {batches && !visibleBatches.length && (
                                    <div className="px-3 py-2 text-sm text-ink-subtle">No batches match that filter.</div>
                                )}
                                {visibleBatches.map((b) => (
                                    <label key={b.id} className="flex items-start gap-2 px-3 py-2 text-sm hover:bg-surface-hover cursor-pointer">
                                        <input type="checkbox" className={checkClass} checked={form.batchIds.includes(b.id)}
                                            onChange={() => set("batchIds", form.batchIds.includes(b.id)
                                                ? form.batchIds.filter((x) => x !== b.id)
                                                : [...form.batchIds, b.id])} />
                                        <span className="min-w-0">
                                            <span className="font-medium text-ink">{b.name}</span>
                                            <span className="block text-[11px] text-ink-subtle">
                                                {b.time} · {b.teacher} · {b.planType.replace(/_/g, " ").toLowerCase()}
                                                {!b.active && " · inactive"}
                                            </span>
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}

                    {form.customerScope === "SELECTED" && (
                        <div className="mt-4">
                            <input className={inputClass} placeholder="Search name, email or phone…" value={userQuery}
                                onChange={(e) => setUserQuery(e.target.value)} aria-label="Search customers" />
                            {userResults.length > 0 && (
                                <ul className="mt-2 border border-hairline rounded-control divide-y divide-hairline max-h-40 overflow-y-auto">
                                    {userResults.map((u) => (
                                        <li key={u.id}>
                                            <button type="button"
                                                className="w-full text-left px-3 py-2 text-sm hover:bg-surface-hover disabled:opacity-50"
                                                disabled={form.users.some((x) => x.id === u.id)}
                                                onClick={() => {
                                                    set("users", [...form.users, u]);
                                                    setUserQuery("");
                                                    setUserResults([]);
                                                }}>
                                                <span className="font-medium text-ink">{u.name}</span>
                                                <span className="block text-[11px] text-ink-subtle">{u.email}</span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {form.users.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 mt-2">
                                    {form.users.map((u) => (
                                        <span key={u.id} className="inline-flex items-center gap-1 text-xs pl-2.5 pr-1 py-1 rounded-full bg-brand/10 text-brand border border-brand/30">
                                            {u.name}
                                            <button type="button" aria-label={`Remove ${u.name}`} className="hover:text-ink px-0.5"
                                                onClick={() => set("users", form.users.filter((x) => x.id !== u.id))}>✕</button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </section>

                <section>
                    <h4 className="text-sm font-semibold text-ink mb-3">Rules</h4>
                    <div className="space-y-2">
                        <label className="flex items-start gap-2 text-sm text-ink-muted cursor-pointer">
                            <input type="checkbox" className={checkClass} checked={form.firstPurchaseOnly}
                                onChange={(e) => set("firstPurchaseOnly", e.target.checked)} />
                            First paid purchase only
                            <span className="block text-[11px] text-ink-subtle">A member with any earlier paid plan can&rsquo;t use this code again.</span>
                        </label>
                        <label className="flex items-start gap-2 text-sm text-ink-muted cursor-pointer">
                            <input type="checkbox" className={checkClass} checked={form.allowStacking}
                                onChange={(e) => set("allowStacking", e.target.checked)} />
                            Allow stacking with referral credit
                            <span className="block text-[11px] text-ink-subtle">Off by default: with this off, a code is refused on an order that already carries a referral discount.</span>
                        </label>
                        <label className="flex items-start gap-2 text-sm text-ink-muted cursor-pointer">
                            <input type="checkbox" className={checkClass} checked={form.restoreOnRefund}
                                onChange={(e) => set("restoreOnRefund", e.target.checked)} />
                            Give the redemption back on a full refund
                            <span className="block text-[11px] text-ink-subtle">Off by default, so a refund-and-rejoin loop can&rsquo;t reuse a one-use code.</span>
                        </label>
                    </div>
                </section>

                <div className="flex justify-end gap-2 pt-2 border-t border-hairline">
                    <Button type="button" variant="secondary" shape="pill" onClick={onClose}>Cancel</Button>
                    <Button type="submit" shape="pill" loading={busy}>
                        {editing ? "Save changes" : "Create campaign"}
                    </Button>
                </div>
            </form>
        </Modal>
    );
}
