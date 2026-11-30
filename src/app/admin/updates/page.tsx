"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import DTable from "@/components/admin/DTable";
import EntityFormModal, { type EntityValues, type FieldDef } from "@/components/admin/EntityFormModal";
import { PageHeader, PageLoading, StatusBadge, TableActions, ActionButton, useConfirmDialog } from "@/components/admin/ui";
import { useToast } from "@/components/admin/Toast";

type Update = {
    id: string;
    title: string;
    slug: string;
    excerpt: string | null;
    body: string;
    imageUrl: string | null;
    videoUrl: string | null;
    status: string;
    publishedAt: string | null;
    [k: string]: unknown;
};

const FIELDS: FieldDef[] = [
    { name: "title", label: "Headline", required: true, placeholder: "New weekend batch for US time zones" },
    { name: "excerpt", label: "Short summary (shown on the homepage card)", type: "textarea" },
    { name: "body", label: "Article (Markdown supported: **bold**, ## headings, - lists, links)", type: "textarea", required: true },
    { name: "imageUrl", label: "Cover image (optional)", type: "image" },
    { name: "videoUrl", label: "Video (optional)", type: "video" },
    {
        name: "status",
        label: "Status",
        type: "select",
        options: [
            { label: "Draft", value: "DRAFT" },
            { label: "Published", value: "PUBLISHED" },
            { label: "Archived", value: "ARCHIVED" },
        ],
    },
];

async function upload(kind: "image" | "video", file: File): Promise<string> {
    const fd = new FormData();
    fd.append("kind", "content");
    fd.append("file", file);
    const res = await fetch(`/api/admin/content/${kind}`, { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Upload failed");
    return data.url as string;
}

export function AdminUpdatesContent({ embedded = false }: { embedded?: boolean } = {}) {
    const { showToast } = useToast();
    const { confirm, dialog } = useConfirmDialog();
    const [updates, setUpdates] = useState<Update[] | null>(null);
    const [modal, setModal] = useState<{ row?: Update } | null>(null);

    const load = useCallback(async () => {
        const res = await fetch("/api/admin/updates");
        if (res.ok) setUpdates((await res.json()).updates);
        else setUpdates([]);
    }, []);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount
    useEffect(() => { load(); }, [load]);

    const save = async (values: EntityValues) => {
        const res = await fetch("/api/admin/updates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...values, id: modal?.row?.id }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Save failed");
        setModal(null);
        showToast("success", "Update saved.");
        load();
    };

    const remove = async (id: string) => {
        const ok = await confirm({ title: "Delete this update?", confirmLabel: "Delete", tone: "danger" });
        if (!ok) return;
        const res = await fetch(`/api/admin/updates?id=${encodeURIComponent(id)}`, { method: "DELETE" });
        if (!res.ok) return showToast("error", "Could not delete.");
        showToast("success", "Deleted.");
        load();
    };

    if (!updates) return <PageLoading title="Recent updates" />;

    return (
        <div>
            {dialog}
            {!embedded && (
                <PageHeader
                    title="Recent updates"
                    subtitle="News articles for the homepage “Recent updates” section. Each can carry a cover image and an optional video."
                />
            )}
            <DTable
                data={updates}
                title="Updates"
                onCreate={() => setModal({})}
                columns={[
                    { header: "Headline", accessor: "title", className: "font-medium" },
                    { header: "Media", accessor: (u: Update) => [u.imageUrl ? "Image" : null, u.videoUrl ? "Video" : null].filter(Boolean).join(" + ") || "—" },
                    { header: "Published", accessor: (u: Update) => (u.publishedAt ? new Date(u.publishedAt).toLocaleDateString() : "—") },
                    { header: "Status", accessor: (u: Update) => <StatusBadge status={u.status} /> },
                ]}
                actions={(u: Update) => (
                    <TableActions>
                        {u.status === "PUBLISHED" && (
                            <Link href={`/updates/${u.slug}`} target="_blank" className="text-xs font-semibold text-primary hover:underline px-2">
                                View
                            </Link>
                        )}
                        <ActionButton onClick={() => setModal({ row: u })}>Edit</ActionButton>
                        <ActionButton tone="danger" onClick={() => remove(u.id)}>Delete</ActionButton>
                    </TableActions>
                )}
            />
            {modal && (
                <EntityFormModal
                    title={modal.row ? "Edit update" : "New update"}
                    fields={FIELDS}
                    initial={
                        modal.row
                            ? {
                                  title: modal.row.title,
                                  excerpt: modal.row.excerpt ?? "",
                                  body: modal.row.body,
                                  imageUrl: modal.row.imageUrl ?? "",
                                  videoUrl: modal.row.videoUrl ?? "",
                                  status: modal.row.status,
                              }
                            : { status: "DRAFT" }
                    }
                    submitLabel={modal.row ? "Save" : "Create"}
                    onCancel={() => setModal(null)}
                    onSubmit={save}
                    uploadImage={(f) => upload("image", f)}
                    uploadVideo={(f) => upload("video", f)}
                />
            )}
        </div>
    );
}

export default function AdminUpdatesPage() {
    return <AdminUpdatesContent />;
}
