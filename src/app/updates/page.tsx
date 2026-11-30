import type { Metadata } from "next";
import PageHeader from "@/components/PageHeader";
import { UpdateCard } from "@/components/RecentUpdates";
import { getPublishedUpdates } from "@/lib/site-updates";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Recent Updates",
    description: "News, new batches, workshops and announcements from Shakti Yoga Kendra.",
    alternates: { canonical: "/updates" },
};

export default async function UpdatesPage() {
    const updates = await getPublishedUpdates(60);
    return (
        <main>
            <PageHeader title="Recent updates" subtitle="News, new batches, workshops and announcements from Shakti Yoga Kendra." />
            <section className="bg-background px-4 py-14 sm:px-8">
                <div className="mx-auto max-w-6xl">
                    {updates.length === 0 ? (
                        <p className="text-center font-sans text-text/60">No updates yet — check back soon.</p>
                    ) : (
                        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                            {updates.map((u) => (
                                <UpdateCard key={u.id} u={u} />
                            ))}
                        </div>
                    )}
                </div>
            </section>
        </main>
    );
}
