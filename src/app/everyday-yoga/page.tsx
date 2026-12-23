import type { Metadata } from "next";
import { getHomePageContent } from "@/lib/cms";
import { listActiveRecurringBatches } from "@/lib/batches";
import EverydayYogaClient from "./EverydayYogaClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Everyday Yoga — Daily Live Classes",
    description:
        "Daily live online yoga classes over Google Meet across global time zones (India, London, Paris/Berlin, Sydney/Melbourne, Brisbane, US East & West) with real-time teacher corrections.",
    alternates: { canonical: "/everyday-yoga" },
};

export default async function EverydayYogaPage() {
    const [homeCms, batches] = await Promise.all([
        getHomePageContent(),
        listActiveRecurringBatches(),
    ]);

    return (
        <EverydayYogaClient
            videoSrc={homeCms.class_video}
            videoTitle={homeCms.class_video_title}
            batches={batches}
        />
    );
}
