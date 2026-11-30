"use client";

import { useCallback, useEffect, useState } from "react";
import DTable from "@/components/admin/DTable";
import EntityFormModal, { type EntityValues, type FieldDef } from "@/components/admin/EntityFormModal";
import { PageHeader, PageLoading, StatusBadge, TableActions, ActionButton, useConfirmDialog } from "@/components/admin/ui";
import { useToast } from "@/components/admin/Toast";

type Review = {
    id: string;
    authorName: string;
    rating: number;
    text: string;
    reviewedAt: string;
    authorPhoto: string | null;
    sortOrder: number;
    published: string;
    [k: string]: unknown;
};

const FIELDS: FieldDef[] = [
    { name: "authorName", label: "Reviewer name (as shown on Google)", required: true },
    {
        name: "rating",
        label: "Stars",
        type: "select",
        options: ["5", "4", "3", "2", "1"].map((v) => ({ label: `${v} ★`, value: v })),
    },
    { name: "text", label: "Review text (copy it exactly from Google)", type: "textarea", required: true },
    { name: "reviewedAt", label: "Date posted on Google", type: "date" },
    { name: "authorPhoto", label: "Reviewer photo (optional)", type: "image" },
    { name: "sortOrder", label: "Order (lower shows first)", type: "number" },
    { name: "published", label: "Show on homepage", type: "select", options: [{ label: "Yes", value: "true" }, { label: "No", value: "false" }] },
];

export function AdminGoogleReviewsContent({ embedded = false }: { embedded?: boolean } = {}) {
    const { showToast } = useToast();
    const { confirm, dialog } = useConfirmDialog();
    const [reviews, setReviews] = useState<Review[] | null>(null);
    const [modal, setModal] = useState<{ row?: Review } | null>(null);

    const load = useCallback(async () => {
        const res = await fetch("/api/admin/google-reviews");
        setReviews(res.ok ? (await res.json()).reviews : []);
    }, []);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount
    useEffect(() => { load(); }, [load]);

    const save = async (values: EntityValues) => {
        const res = await fetch("/api/admin/google-reviews", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...values, id: modal?.row?.id }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Save failed");
        setModal(null);
        showToast("success", "Review saved.");
        load();
    };

    const remove = async (id: string) => {
        const ok = await confirm({ title: "Delete this review?", confirmLabel: "Delete", tone: "danger" });
        if (!ok) return;
        const res = await fetch(`/api/admin/google-reviews?id=${encodeURIComponent(id)}`, { method: "DELETE" });
        if (!res.ok) return showToast("error", "Could not delete.");
        showToast("success", "Deleted.");
        load();
    };

    if (!reviews) return <PageLoading title="Google reviews" />;

    return (
        <div>
            {dialog}
            {!embedded && (
                <PageHeader
                    title="Google reviews"
                    subtitle="Reviews from your Google Business profile, shown on the homepage. Set the overall rating and the Google link in Pages CMS → Homepage."
                />
            )}
            {embedded && (
                <p className="text-xs text-ink-subtle mb-3">
                    Copy reviews from your Google Business profile. The overall star rating, review count and “See all on Google” link are set in Pages CMS → Homepage.
                </p>
            )}
            <DTable
                data={reviews}
                title="Google reviews"
                onCreate={() => setModal({})}
                columns={[
                    { header: "Reviewer", accessor: "authorName", className: "font-medium" },
                    { header: "Stars", accessor: (r: Review) => "★".repeat(r.rating) },
                    { header: "Review", accessor: (r: Review) => <span className="line-clamp-2 max-w-md">{r.text}</span> },
                    { header: "Order", accessor: "sortOrder" },
                    { header: "Shown", accessor: (r: Review) => <StatusBadge status={r.published === "true" ? "PUBLISHED" : "DRAFT"} /> },
                ]}
                actions={(r: Review) => (
                    <TableActions>
                        <ActionButton onClick={() => setModal({ row: r })}>Edit</ActionButton>
                        <ActionButton tone="danger" onClick={() => remove(r.id)}>Delete</ActionButton>
                    </TableActions>
                )}
            />
            {modal && (
                <EntityFormModal
                    title={modal.row ? "Edit review" : "Add Google review"}
                    fields={FIELDS}
                    initial={
                        modal.row
                            ? {
                                  authorName: modal.row.authorName,
                                  rating: String(modal.row.rating),
                                  text: modal.row.text,
                                  reviewedAt: modal.row.reviewedAt,
                                  authorPhoto: modal.row.authorPhoto ?? "",
                                  sortOrder: modal.row.sortOrder,
                                  published: modal.row.published,
                              }
                            : { rating: "5", published: "true", sortOrder: 0 }
                    }
                    submitLabel={modal.row ? "Save" : "Add"}
                    onCancel={() => setModal(null)}
                    onSubmit={save}
                    uploadImage={async (file) => {
                        const fd = new FormData();
                        fd.append("kind", "content");
                        fd.append("file", file);
                        const res = await fetch("/api/admin/content/image", { method: "POST", body: fd });
                        const data = await res.json().catch(() => ({}));
                        if (!res.ok) throw new Error(data.error || "Upload failed");
                        return data.url as string;
                    }}
                />
            )}
        </div>
    );
}

export default function AdminGoogleReviewsPage() {
    return <AdminGoogleReviewsContent />;
}
