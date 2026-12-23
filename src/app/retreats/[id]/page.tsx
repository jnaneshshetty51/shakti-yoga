import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import Breadcrumbs from "@/components/Breadcrumbs";
import EnquiryForm from "./EnquiryForm";
import { RETREAT_WAITLIST_COPY, formatCohortDateRange, isConfirmedFutureCohort } from "@/lib/retreats-shared";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = { RETREAT: "Retreat", WORKSHOP: "Workshop", EVENT: "Event" };

async function getRetreat(id: string) {
    const retreat = await prisma.retreat.findUnique({ where: { id } });
    if (!retreat || retreat.status !== "PUBLISHED") return null;
    return retreat;
}

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
    const { id } = await props.params;
    const retreat = await getRetreat(id);
    if (!retreat) return {};
    const description = retreat.description?.slice(0, 155) ?? `${KIND_LABEL[retreat.kind]} at Shakti Yoga Kendra${retreat.location ? ` — ${retreat.location}` : ""}.`;
    return {
        title: retreat.name,
        description,
        alternates: { canonical: `/retreats/${id}` },
        openGraph: {
            type: "website",
            title: retreat.name,
            description,
            url: `/retreats/${id}`,
            ...(retreat.images[0] ? { images: [retreat.images[0]] } : {}),
        },
    };
}

export default async function RetreatDetailPage(props: { params: Promise<{ id: string }> }) {
    const { id } = await props.params;
    const retreat = await getRetreat(id);
    if (!retreat) notFound();

    const isOpenForBooking = isConfirmedFutureCohort({
        status: String(retreat.status),
        startDate: retreat.startDate,
        endDate: retreat.endDate,
    });

    return (
        <div className="max-w-2xl mx-auto px-4 py-16">
            <Breadcrumbs items={[{ label: "Retreats & Events", href: "/retreats" }, { label: retreat.name }]} />

            <span className="text-[11px] font-semibold uppercase tracking-wider text-secondary">{KIND_LABEL[retreat.kind]}</span>
            <h1 className="font-serif text-3xl text-gray-800 mt-1 mb-2">{retreat.name}</h1>
            <p className="text-gray-500 mb-1">
                {isOpenForBooking
                    ? formatCohortDateRange(retreat.startDate, retreat.endDate)
                    : RETREAT_WAITLIST_COPY}
            </p>
            {retreat.location && <p className="text-gray-500 mb-4">{retreat.location}</p>}
            {retreat.description && <p className="text-gray-600 mb-8 whitespace-pre-line">{retreat.description}</p>}

            {isOpenForBooking ? (
                <EnquiryForm retreatId={retreat.id} />
            ) : (
                <div className="bg-white border border-primary/15 rounded-2xl p-6 space-y-4">
                    <p className="text-sm font-semibold text-primary">{RETREAT_WAITLIST_COPY}</p>
                    <p className="text-sm text-gray-600">
                        This cohort is not currently open for reservations. Join the waitlist and we will notify you as soon as the next dates are confirmed.
                    </p>
                    <Link
                        href="/retreats#inquiry-form"
                        className="inline-block px-6 py-2.5 rounded-full bg-secondary text-white text-xs font-bold uppercase tracking-widest hover:bg-primary transition-colors"
                    >
                        Join Waitlist →
                    </Link>
                </div>
            )}
        </div>
    );
}
