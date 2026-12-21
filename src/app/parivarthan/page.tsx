import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import ParivarthanClient, { type ParivarthanStory } from "./ParivarthanClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Parivarthan — Transformative Stories",
    description:
        "Real transformation stories from Shakti Yoga Kendra practitioners — pain relief, calmer minds, and a daily practice that lasts.",
    alternates: { canonical: "/parivarthan" },
};

async function getPublishedStories(): Promise<ParivarthanStory[]> {
    try {
        const rows = await prisma.story.findMany({
            where: { status: "PUBLISHED" },
            orderBy: { createdAt: "desc" },
            include: { user: { select: { name: true } } },
        });
        return rows.map((s) => ({
            id: s.id,
            name: s.user?.name || s.authorName,
            location: s.location || "",
            plan: s.planType || "",
            quote: s.quote,
            content: s.content || "",
            rating: s.rating,
            imageUrl: s.imageUrl || null,
            videoUrl: s.videoUrl || null,
        }));
    } catch {
        return [];
    }
}

export default async function ParivarthanPage() {
    const stories = await getPublishedStories();
    return <ParivarthanClient stories={stories} />;
}
