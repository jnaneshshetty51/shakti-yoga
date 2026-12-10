"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Button, StatusBadge, Tabs } from "@/components/admin/ui";
import { useToast } from "@/components/admin/Toast";
import { Modal, money, usageLabel, when } from "./promo-ui";
import type { CampaignView, RedemptionView } from "@/lib/promo-admin";

/**
 * One campaign: its configuration, the redemptions against it, the holds currently
 * blocking its slots, and every admin change recorded against it.
 *
 * The redemption table is rendered entirely from `RedemptionView`, which reads the
 * redemption's own snapshot columns — so this stays a true record of what each
 * customer was charged even after the campaign is edited below it.
 */

type Hold = {
    id: string;
    customer: { name: string; email: string } | null;
    paymentId: string | null;
    gross: number;
    discount: number;
    net: number;
    expiresAt: string;
};

type AuditRow = {
    id: string;
    action: string;
    actorEmail: string | null;
    before: unknown;
    after: unknown;
    ip: string | null;
    createdAt: string;
};

type Detail = {
    campaign: CampaignView;
    redemptions: RedemptionView[];
    redemptionTotal: number;
    holds: Hold[];
    audit: AuditRow[];
};

type Tab = "overview" | "redemptions" | "activity";

const cell = "px-3 py-2 align-top text-sm";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-4 py-1.5 border-b border-hairline last:border-0">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle shrink-0">{label}</dt>
            <dd className="text-sm text-ink text-right min-w-0 break-words">{value}</dd>
        </div>
    );
}

export default function CampaignDetail({
    campaignId, onClose, onEdit,
}: {
    campaignId: string;
    onClose: () => void;
    onEdit: (c: CampaignView) => void;
}) {
    const { showToast } = useToast();
    const [detail, setDetail] = useState<Detail | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<Tab>("overview");
    const [page, setPage] = useState(1);

    const load = useCallback(async () => {
        try {
            const res = await fetch(`/api/admin/promo/${campaignId}?page=${page}&pageSize=25`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Could not load this campaign.");
            setDetail(data);
            setError(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not load this campaign.");
        }
    }, [campaignId, page]);

    useEffect(() => { load(); }, [load]);

    const sweep = async () => {
        try {
            const res = await fetch(`/api/admin/promo/${campaignId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "sweep" }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Sweep failed.");
            showToast("success", data.released ? `Released ${data.released} timed-out hold(s)` : "No holds to release");
            load();
        } catch (err) {
            showToast("error", err instanceof Error ? err.message : "Sweep failed.");
        }
    };

    const c = detail?.campaign;
    const discountText = c
        ? c.discountType === "PERCENT"
            ? `${c.percent}%${c.maxDiscount != null ? ` (cap ${money(c.maxDiscount, c.currency)})` : ""}`
            : `${money(c.amount, c.currency)}${c.maxDiscount != null ? ` (cap ${money(c.maxDiscount, c.currency)})` : ""}`
        : "";

    return (
        <Modal
            title={c ? `${c.code} — ${c.campaignName}` : "Promo campaign"}
            subtitle={c ? `${usageLabel(c.redeemedCount, c.usageLimit, c.liveHolds)} · ${discountText}` : undefined}
            onClose={onClose}
            wide
            footer={c ? (
                <>
                    <a
                        href={`/api/admin/promo/export?kind=redemptions&campaignId=${c.id}`}
                        download
                        className="inline-flex items-center px-3 py-1.5 rounded-control text-sm font-medium border border-hairline bg-surface text-ink hover:bg-surface-hover transition-colors"
                    >
                        Export redemptions
                    </a>
                    <Button shape="pill" onClick={() => onEdit(c)}>Edit campaign</Button>
                </>
            ) : undefined}
        >
            <div className="px-6 pt-4">
                <Tabs
                    active={tab}
                    onChange={setTab}
                    tabs={[
                        { key: "overview", label: "Overview" },
                        { key: "redemptions", label: "Redemptions", count: detail?.redemptionTotal ?? 0 },
                        { key: "activity", label: "Admin activity", count: detail?.audit.length ?? 0 },
                    ]}
                />
            </div>

            {error && <p className="mx-6 mt-4 text-sm text-red-600">{error}</p>}
            {!detail && !error && <p className="px-6 py-10 text-sm text-ink-subtle">Loading…</p>}

            {detail && c && tab === "overview" && (
                <div className="p-6 space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                        <dl>
                            <Row label="Status" value={<span className="inline-flex gap-1.5 items-center"><StatusBadge status={c.effectiveStatus} /><span className="text-[11px] text-ink-subtle">stored {c.status}</span></span>} />
                            <Row label="Discount" value={discountText} />
                            <Row label="Minimum purchase" value={money(c.minPurchase, c.currency)} />
                            <Row label="Budget" value={c.budget == null ? "Unlimited" : `${money(c.discountGiven, c.currency)} of ${money(c.budget, c.currency)}`} />
                            <Row label="Window" value={`${when(c.startsAt)} → ${c.expiresAt ? when(c.expiresAt) : "no expiry"}`} />
                            <Row label="Currency" value={c.currency} />
                        </dl>
                        <dl>
                            <Row label="Memberships" value={c.planScope === "ALL" ? "All" : c.planKeys.join(", ").replace(/_/g, " ")} />
                            <Row label="Classes" value={c.classScope === "ALL" ? "All" : c.batches.map((b) => b.name).join(", ") || "—"} />
                            <Row label="Customers" value={c.customerScope === "SELECTED" ? `${c.customers.length} selected` : c.customerScope.toLowerCase()} />
                            <Row label="Trial status" value={c.trialScope.replace(/_/g, " ").toLowerCase()} />
                            <Row label="Rules" value={[c.firstPurchaseOnly && "first purchase", c.allowStacking && "stackable", c.restoreOnRefund && "refund restores"].filter(Boolean).join(" · ") || "standard"} />
                            <Row label="Created by" value={c.createdByEmail ?? "—"} />
                        </dl>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {[
                            ["Gross booked", money(c.discountGiven + c.revenue, c.currency)],
                            ["Discount given", money(c.discountGiven, c.currency)],
                            ["Revenue", money(c.revenue, c.currency)],
                            ["In holds", `${money(c.heldDiscount, c.currency)} · ${c.liveHolds}`],
                        ].map(([label, value]) => (
                            <div key={label} className="p-3 rounded-control bg-surface-sunken border border-hairline">
                                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">{label}</div>
                                <div className="text-lg font-semibold text-ink mt-0.5 num">{value}</div>
                            </div>
                        ))}
                    </div>

                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <h4 className="text-sm font-semibold text-ink">Open reservations</h4>
                            {detail.holds.length > 0 && (
                                <Button size="sm" variant="secondary" onClick={sweep}>Release timed-out holds</Button>
                            )}
                        </div>
                        {!detail.holds.length ? (
                            <p className="text-sm text-ink-subtle">Nobody is mid-checkout with this code right now.</p>
                        ) : (
                            <div className="border border-hairline rounded-control overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead className="bg-black/[0.02] text-[11px] uppercase tracking-wider text-ink-subtle">
                                        <tr><th className={cell}>Customer</th><th className={cell}>Net payable</th><th className={cell}>Discount held</th><th className={cell}>Expires</th></tr>
                                    </thead>
                                    <tbody className="divide-y divide-hairline">
                                        {detail.holds.map((h) => (
                                            <tr key={h.id}>
                                                <td className={cell}>
                                                    <div className="font-medium text-ink">{h.customer?.name ?? "—"}</div>
                                                    <div className="text-[11px] text-ink-subtle">{h.customer?.email}</div>
                                                </td>
                                                <td className={cell}>{money(h.net, c.currency)}</td>
                                                <td className={cell}>{money(h.discount, c.currency)}</td>
                                                <td className={cell}>{when(h.expiresAt)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {detail && c && tab === "redemptions" && (
                <div className="p-6">
                    {!detail.redemptions.length ? (
                        <p className="text-sm text-ink-subtle">No redemptions yet.</p>
                    ) : (
                        <>
                            <div className="border border-hairline rounded-control overflow-x-auto">
                                <table className="w-full text-left text-sm min-w-[720px]">
                                    <thead className="bg-black/[0.02] text-[11px] uppercase tracking-wider text-ink-subtle">
                                        <tr>
                                            <th className={cell}>Customer</th><th className={cell}>Code used</th>
                                            <th className={cell}>Plan</th><th className={cell}>Gross</th>
                                            <th className={cell}>Discount</th><th className={cell}>Paid</th>
                                            <th className={cell}>Payment</th><th className={cell}>When</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-hairline">
                                        {detail.redemptions.map((r) => (
                                            <tr key={r.id}>
                                                <td className={cell}>
                                                    <div className="font-medium text-ink">{r.customer?.name ?? "Deleted account"}</div>
                                                    <div className="text-[11px] text-ink-subtle">{r.customer?.email}</div>
                                                </td>
                                                <td className={cell}>
                                                    <span className="font-mono text-xs">{r.code}</span>
                                                    {r.code !== c.code && <Badge tone="amber" className="ml-1">renamed</Badge>}
                                                </td>
                                                <td className={cell}>{(r.planKey ?? r.planType ?? "—").replace(/_/g, " ")}</td>
                                                <td className={cell}>{money(r.gross, r.currency)}</td>
                                                <td className={cell}>−{money(r.discount, r.currency)}</td>
                                                <td className={cell}>{money(r.net, r.currency)}</td>
                                                <td className={cell}>
                                                    {r.payment ? (
                                                        <>
                                                            <StatusBadge status={r.payment.status} />
                                                            {r.payment.refunded > 0 && (
                                                                <div className="text-[11px] text-ink-subtle">{money(r.payment.refunded, r.currency)} refunded</div>
                                                            )}
                                                        </>
                                                    ) : <span className="text-ink-subtle">no row</span>}
                                                </td>
                                                <td className={cell}>
                                                    <div>{when(r.redeemedAt)}</div>
                                                    {r.reversedAt && <div className="text-[11px] text-red-600">reversed {when(r.reversedAt)}</div>}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <div className="flex items-center justify-between mt-3 text-xs text-ink-muted">
                                <span>
                                    {detail.redemptionTotal} redemption(s) · filtered page {page} ·
                                    gross {money(c.discountGiven + c.revenue, c.currency)}, discount {money(c.discountGiven, c.currency)}, net {money(c.revenue, c.currency)}
                                </span>
                                <span className="flex gap-2">
                                    <button className="underline disabled:opacity-40" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
                                    <button className="underline disabled:opacity-40" disabled={page * 25 >= detail.redemptionTotal} onClick={() => setPage((p) => p + 1)}>Next</button>
                                </span>
                            </div>
                            <p className="text-[11px] text-ink-subtle mt-2">
                                Each line is the price the customer was actually charged. Editing this campaign cannot rewrite them.
                                <Link className="underline ml-1" href="/admin/audit">Full audit trail</Link>
                            </p>
                        </>
                    )}
                </div>
            )}

            {detail && c && tab === "activity" && (
                <div className="p-6">
                    {!detail.audit.length ? (
                        <p className="text-sm text-ink-subtle">No admin changes recorded against this campaign yet.</p>
                    ) : (
                        <ul className="space-y-2">
                            {detail.audit.map((a) => (
                                <li key={a.id} className="border border-hairline rounded-control p-3">
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                        <span className="text-sm font-semibold text-ink">{a.action}</span>
                                        <span className="text-[11px] text-ink-subtle">{when(a.createdAt)}</span>
                                    </div>
                                    <div className="text-[11px] text-ink-subtle">
                                        {a.actorEmail ?? "system"}{a.ip ? ` · ${a.ip}` : ""}
                                    </div>
                                    {(a.before != null || a.after != null) && (
                                        <details className="mt-1.5">
                                            <summary className="text-[11px] text-ink-muted cursor-pointer">Changes</summary>
                                            <pre className="mt-1 text-[11px] bg-surface-sunken rounded-control p-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify({ before: a.before, after: a.after }, null, 2)}</pre>
                                        </details>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </Modal>
    );
}
