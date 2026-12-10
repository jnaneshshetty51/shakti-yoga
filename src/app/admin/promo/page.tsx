"use client";

import { useCallback, useEffect, useState } from "react";
import { LuTriangleAlert, LuDownload, LuGift, LuTicket, LuTrendingDown, LuUsers } from "react-icons/lu";
import DTable from "@/components/admin/DTable";
import { StatCard } from "@/components/admin/StatCard";
import { useToast } from "@/components/admin/Toast";
import {
    ActionButton, Badge, Button, Menu, MenuItem, PageHeader, PageLoading,
    StatusBadge, TableActions, Tabs, inputClass, useConfirmDialog,
} from "@/components/admin/ui";
import CampaignForm from "@/components/admin/promo/CampaignForm";
import CampaignDetail from "@/components/admin/promo/CampaignDetail";
import { money, usageLabel, when } from "@/components/admin/promo/promo-ui";
import type { CampaignView, PromoAlert, RedemptionView } from "@/lib/promo-admin";

/**
 * Promo codes: campaigns, their redemption ledger, and exports.
 *
 * Server-driven paging throughout — the totals on each row (redeemed, live holds,
 * remaining, discount given, revenue) are derived from the redemption ledger at read
 * time, so what this table shows is what the reservation guards in `promo.ts` are
 * enforcing on checkout, not a counter that could have drifted.
 */

const PAGE_SIZE = 25;

type Stats = {
    campaigns: number;
    usable: number;
    redemptions: number;
    discountGiven: number;
    revenue: number;
};

type Ledger = {
    redemptions: RedemptionView[];
    totalCount: number;
    totals: { gross: number; discount: number; net: number };
};

const STATUS_FILTER = [
    { label: "Active", value: "ACTIVE" },
    { label: "Draft", value: "DRAFT" },
    { label: "Scheduled", value: "SCHEDULED" },
    { label: "Paused", value: "PAUSED" },
    { label: "Exhausted", value: "EXHAUSTED" },
    { label: "Expired", value: "EXPIRED" },
    { label: "Archived", value: "ARCHIVED" },
];

const discountLabel = (c: CampaignView) =>
    c.discountType === "PERCENT"
        ? `${c.percent}%${c.maxDiscount != null ? ` ≤ ${money(c.maxDiscount, c.currency)}` : ""}`
        : money(c.amount, c.currency);

function scopeLabel(c: CampaignView): string {
    const parts = [
        c.planScope === "ALL" ? "all plans" : `${c.planKeys.length} plan(s)`,
        c.classScope === "ALL" ? "all classes" : `${c.batches.length} batch(es)`,
    ];
    if (c.customerScope === "SELECTED") parts.push(`${c.customers.length} customer(s)`);
    else if (c.customerScope !== "ALL") parts.push(c.customerScope.toLowerCase());
    if (c.firstPurchaseOnly) parts.push("first purchase");
    return parts.join(" · ");
}

export function AdminPromoContent({ embedded = false }: { embedded?: boolean } = {}) {
    const { showToast } = useToast();
    const { confirm, dialog } = useConfirmDialog();
    const [view, setView] = useState<"campaigns" | "redemptions">("campaigns");

    const [campaigns, setCampaigns] = useState<CampaignView[]>([]);
    const [stats, setStats] = useState<Stats | null>(null);
    const [alerts, setAlerts] = useState<PromoAlert[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("");
    const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "createdAt", dir: "desc" });
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState<string | null>(null);

    const [ledger, setLedger] = useState<Ledger | null>(null);
    const [ledgerPage, setLedgerPage] = useState(1);
    const [ledgerSearch, setLedgerSearch] = useState("");
    const [ledgerStatus, setLedgerStatus] = useState("");
    const [ledgerLoading, setLedgerLoading] = useState(false);

    const [editing, setEditing] = useState<{ open: boolean; campaign: CampaignView | null }>({ open: false, campaign: null });
    const [detailId, setDetailId] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const p = new URLSearchParams({
                page: String(page), pageSize: String(PAGE_SIZE), sort: sort.key, dir: sort.dir,
            });
            if (search) p.set("q", search);
            if (status) p.set("status", status);
            const res = await fetch(`/api/admin/promo?${p}`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Could not load promo campaigns.");
            setCampaigns(data.campaigns ?? []);
            setTotal(data.totalCount ?? 0);
            setStats(data.stats ?? null);
            setAlerts(data.alerts ?? []);
            setFailed(null);
        } catch (err) {
            setFailed(err instanceof Error ? err.message : "Could not load promo campaigns.");
        } finally {
            setLoading(false);
        }
    }, [page, search, status, sort]);

    const loadLedger = useCallback(async () => {
        setLedgerLoading(true);
        try {
            const p = new URLSearchParams({ page: String(ledgerPage), pageSize: String(PAGE_SIZE) });
            if (ledgerSearch) p.set("q", ledgerSearch);
            if (ledgerStatus) p.set("status", ledgerStatus);
            const res = await fetch(`/api/admin/promo/redemptions?${p}`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Could not load redemptions.");
            setLedger(data);
        } catch (err) {
            showToast("error", err instanceof Error ? err.message : "Could not load redemptions.");
        } finally {
            setLedgerLoading(false);
        }
    }, [ledgerPage, ledgerSearch, ledgerStatus, showToast]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => { if (view === "redemptions") loadLedger(); }, [view, loadLedger]);

    const act = async (c: CampaignView, action: string, label: string) => {
        if (action === "archive" || action === "delete") {
            const ok = await confirm({
                title: action === "archive" ? `Archive ${c.code}?` : `Delete ${c.code}?`,
                message: action === "archive"
                    ? "Customers can no longer use it. Redemption history stays intact, and it can't be reactivated — duplicate it instead."
                    : "Only campaigns with no redemptions can be deleted. This can't be undone.",
                confirmLabel: action === "archive" ? "Archive" : "Delete",
                tone: "danger",
            });
            if (!ok) return;
        }
        try {
            const res = await fetch(`/api/admin/promo/${c.id}`, {
                method: action === "duplicate" ? "POST" : action === "delete" ? "DELETE" : "PATCH",
                headers: { "Content-Type": "application/json" },
                ...(action === "duplicate" || action === "delete" ? {} : { body: JSON.stringify({ action }) }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `${label} failed.`);
            showToast("success", action === "duplicate" ? `Drafted ${data.campaign?.code ?? "a copy"}` : label);
            load();
        } catch (err) {
            showToast("error", err instanceof Error ? err.message : `${label} failed.`);
        }
    };

    // A real <a download> rather than a scripted navigation: the CSV comes back with
    // Content-Disposition: attachment, and the browser needs the anchor to keep the
    // admin on this page while it saves.
    const exportHref = (kind: string) => {
        const p = new URLSearchParams({ kind });
        if (kind === "campaigns") {
            if (status) p.set("status", status);
            if (search) p.set("q", search);
        }
        return `/api/admin/promo/export?${p}`;
    };

    const exportLink = (kind: string, label: string) => (
        <a
            href={exportHref(kind)}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control text-sm font-medium border border-hairline bg-surface text-ink hover:bg-surface-hover transition-colors"
        >
            <LuDownload className="w-4 h-4" /> {label}
        </a>
    );

    if (loading) return <PageLoading title="Promo codes" />;

    const columns = [
        {
            header: "Code", sortKey: "code", accessor: (c: CampaignView) => (
                <div className="min-w-0">
                    <button className="font-mono text-sm font-semibold text-ink hover:underline" onClick={() => setDetailId(c.id)}>{c.code}</button>
                    <div className="text-[11px] text-ink-subtle truncate max-w-[220px]">{c.campaignName}</div>
                </div>
            ),
        },
        { header: "Discount", accessor: (c: CampaignView) => discountLabel(c) },
        {
            header: "Status", sortable: true, sortKey: "status", accessor: (c: CampaignView) => (
                <div className="flex flex-wrap items-center gap-1">
                    <StatusBadge status={c.effectiveStatus} />
                    {c.status !== c.effectiveStatus && <span className="text-[10px] text-ink-subtle">{c.status.toLowerCase()}</span>}
                </div>
            ),
        },
        { header: "Usage", sortable: true, sortKey: "redeemedCount", accessor: (c: CampaignView) => usageLabel(c.redeemedCount, c.usageLimit, c.liveHolds) },
        {
            header: "Given / Revenue", sortable: true, sortKey: "discountSpentMinor", accessor: (c: CampaignView) => (
                <div className="text-xs">
                    <div className="text-secondary">−{money(c.discountGiven, c.currency)}</div>
                    <div className="text-ink-subtle">{money(c.revenue, c.currency)}</div>
                </div>
            ),
        },
        {
            header: "Window", sortable: true, sortKey: "expiresAt", accessor: (c: CampaignView) => (
                <div className="text-xs text-ink-subtle">
                    <div>{c.startsAt ? when(c.startsAt) : "now"}</div>
                    <div>{c.expiresAt ? `to ${when(c.expiresAt)}` : "no expiry"}</div>
                </div>
            ),
        },
        { header: "Applies to", accessor: (c: CampaignView) => <span className="text-xs">{scopeLabel(c)}</span> },
        {
            header: "Created", sortable: true, sortKey: "createdAt", accessor: (c: CampaignView) => (
                <div className="text-xs text-ink-subtle">
                    <div>{when(c.createdAt)}</div>
                    <div className="truncate max-w-[160px]">{c.createdByEmail ?? "—"}</div>
                </div>
            ),
        },
    ];

    const ledgerColumns = [
        {
            header: "Customer", accessor: (r: RedemptionView) => (
                <div className="min-w-0">
                    <div className="font-medium text-ink">{r.customer?.name ?? "Deleted account"}</div>
                    <div className="text-[11px] text-ink-subtle truncate max-w-[220px]">{r.customer?.email}</div>
                </div>
            ),
        },
        { header: "Code", accessor: (r: RedemptionView) => <span className="font-mono text-xs">{r.code}</span> },
        { header: "Campaign", accessor: (r: RedemptionView) => <span className="text-xs">{r.campaignName}</span> },
        { header: "Plan", accessor: (r: RedemptionView) => (r.planKey ?? r.planType ?? "—").replace(/_/g, " ") },
        { header: "Gross", accessor: (r: RedemptionView) => money(r.gross, r.currency) },
        { header: "Discount", accessor: (r: RedemptionView) => <span className="text-secondary">−{money(r.discount, r.currency)}</span> },
        { header: "Paid", accessor: (r: RedemptionView) => money(r.net, r.currency) },
        {
            header: "Payment", accessor: (r: RedemptionView) => (
                <div className="flex flex-wrap items-center gap-1.5">
                    {r.payment ? <StatusBadge status={r.payment.status} /> : <Badge tone="gray">no row</Badge>}
                    {r.status === "REVERSED" && <Badge tone="red">refund restored</Badge>}
                </div>
            ),
        },
        { header: "When", accessor: (r: RedemptionView) => <span className="text-xs">{when(r.redeemedAt)}</span> },
    ];

    return (
        <div>
            {dialog}
            {!embedded && (
                <PageHeader
                    title="Promo codes"
                    subtitle="Discount campaigns, their redemption ledger, and what each one has cost or earned."
                >
                    {exportLink("campaigns", "Export campaigns")}
                    {exportLink("redemptions", "Export redemptions")}
                </PageHeader>
            )}

            {failed && (
                <div className="mb-6 p-3 bg-red-50 border border-red-200 text-red-700 rounded-control text-sm flex items-center justify-between gap-3">
                    <span>{failed}</span>
                    <Button size="sm" variant="secondary" onClick={load}>Retry</Button>
                </div>
            )}

            {alerts.length > 0 && view === "campaigns" && (
                <div className="mb-6 p-3 rounded-control border border-amber-200 bg-amber-50/60">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700 mb-2">
                        <LuTriangleAlert /> Needs attention
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {alerts.slice(0, 6).map((a) => (
                            <button
                                key={`${a.kind}:${a.campaignId}`}
                                onClick={() => setDetailId(a.campaignId)}
                                className="text-xs px-2.5 py-1 rounded-full bg-white border border-amber-200 text-gray-600 hover:border-amber-400 hover:text-gray-800 transition-colors"
                            >
                                <span className="font-mono font-semibold text-amber-800">{a.code}</span>
                                {" · "}{a.detail}
                            </button>
                        ))}
                        {alerts.length > 6 && (
                            <span className="text-xs text-amber-700 self-center">+{alerts.length - 6} more</span>
                        )}
                    </div>
                </div>
            )}

            {stats && (
                <div className="grid grid-cols-2 xl:grid-cols-5 gap-4 mb-6">
                    <StatCard title="Campaigns" value={stats.campaigns} icon={<LuTicket />} accent="blue" />
                    <StatCard title="Usable now" value={stats.usable} icon={<LuGift />} accent="green" />
                    <StatCard title="Redemptions" value={stats.redemptions} icon={<LuUsers />} accent="amber" />
                    <StatCard title="Discount given" prefix="₹" value={stats.discountGiven} icon={<LuTrendingDown />} accent="terracotta" />
                    <StatCard title="Revenue earned" prefix="₹" value={stats.revenue} icon={<LuTrendingDown />} accent="green" />
                </div>
            )}

            <div className="mb-5">
                <Tabs
                    active={view}
                    onChange={setView}
                    tabs={[
                        { key: "campaigns", label: "Campaigns", count: total },
                        { key: "redemptions", label: "Redemption ledger" },
                    ]}
                />
            </div>

            {view === "campaigns" ? (
                <DTable
                    data={campaigns}
                    columns={columns}
                    title="Campaigns"
                    server={{
                        page,
                        pageSize: PAGE_SIZE,
                        totalCount: total,
                        onPageChange: setPage,
                        onSearchChange: (q) => { setSearch(q); setPage(1); },
                        onFilterChange: (_key, value) => { setStatus(value); setPage(1); },
                        onSortChange: (key, dir) => { setSort({ key, dir }); setPage(1); },
                    }}
                    filters={[{ key: "status", label: "statuses", options: STATUS_FILTER }]}
                    onCreate={() => setEditing({ open: true, campaign: null })}
                    actions={(c) => (
                        <TableActions>
                            <ActionButton onClick={() => setDetailId(c.id)}>View</ActionButton>
                            <Menu trigger={<span className="text-ink-subtle hover:text-ink px-1" aria-label={`More actions for ${c.code}`}>⋯</span>}>
                                <MenuItem onClick={() => setEditing({ open: true, campaign: c })}>Edit</MenuItem>
                                <MenuItem onClick={() => navigator.clipboard?.writeText(c.code).then(
                                    () => showToast("success", `${c.code} copied`),
                                    () => showToast("error", "Copy failed"))}>
                                    Copy code
                                </MenuItem>
                                {c.status !== "ACTIVE" && c.status !== "ARCHIVED" && (
                                    <MenuItem onClick={() => act(c, "activate", "Activated")}>Activate</MenuItem>
                                )}
                                {c.effectiveStatus === "ACTIVE" && (
                                    <MenuItem onClick={() => act(c, "pause", "Paused")}>Pause</MenuItem>
                                )}
                                {(c.status === "ACTIVE" || c.status === "SCHEDULED") && (
                                    <MenuItem onClick={() => act(c, "draft", "Moved to draft")}>Move to draft</MenuItem>
                                )}
                                <MenuItem onClick={() => act(c, "duplicate", "Duplicated")}>Duplicate</MenuItem>
                                {c.status !== "ARCHIVED" && (
                                    <MenuItem tone="danger" onClick={() => act(c, "archive", "Archived")}>Archive</MenuItem>
                                )}
                                {!c.redeemedCount && (
                                    <MenuItem tone="danger" onClick={() => act(c, "delete", "Deleted")}>Delete</MenuItem>
                                )}
                            </Menu>
                        </TableActions>
                    )}
                />
            ) : (
                <div>
                    <div className="flex flex-wrap items-center gap-2 mb-4">
                        <input
                            className={`${inputClass} max-w-xs`}
                            placeholder="Search customer name, email or phone…"
                            value={ledgerSearch}
                            onChange={(e) => { setLedgerSearch(e.target.value); setLedgerPage(1); }}
                        />
                        <select
                            className={`${inputClass} w-auto`}
                            aria-label="Redemption status"
                            value={ledgerStatus}
                            onChange={(e) => { setLedgerStatus(e.target.value); setLedgerPage(1); }}
                        >
                            <option value="">All redemption states</option>
                            <option value="ACTIVE">Redeemed</option>
                            <option value="REVERSED">Restored on refund</option>
                        </select>
                        {ledgerLoading && <span className="text-xs text-ink-subtle">Loading…</span>}
                    </div>
                    <DTable
                        data={ledger?.redemptions ?? []}
                        columns={ledgerColumns}
                        title="Redemptions"
                        searchable={false}
                        server={{
                            page: ledgerPage,
                            pageSize: PAGE_SIZE,
                            totalCount: ledger?.totalCount ?? 0,
                            onPageChange: setLedgerPage,
                        }}
                    />
                    {ledger && (
                        <p className="text-xs text-ink-subtle mt-3">
                            Showing the filtered page: gross {money(ledger.totals.gross)}, discounts given {money(ledger.totals.discount)}, net collected {money(ledger.totals.net)}.
                            These come from each redemption&rsquo;s own snapshot, so editing a campaign never rewrites them.
                        </p>
                    )}
                </div>
            )}

            {editing.open && (
                <CampaignForm
                    campaign={editing.campaign}
                    onClose={() => setEditing({ open: false, campaign: null })}
                    onSaved={load}
                />
            )}
            {detailId && (
                <CampaignDetail
                    campaignId={detailId}
                    onClose={() => setDetailId(null)}
                    onEdit={(c) => { setDetailId(null); setEditing({ open: true, campaign: c }); }}
                />
            )}
        </div>
    );
}

export default function AdminPromoPage() {
    return <AdminPromoContent />;
}
