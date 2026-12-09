import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { getHomePageContent } from "@/lib/cms";
import { istParts, istToUtc, parseTimeSlot } from "@/lib/class-schedule";
import EverydayYogaClient, { type EverydayBatch, type TimeZoneKey } from "./EverydayYogaClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Everyday Yoga — Daily Live Classes",
    description:
        "Daily live online yoga classes over Google Meet across global time zones (IST, EST, PST, GMT, AEST) with real-time teacher corrections.",
    alternates: { canonical: "/everyday-yoga" },
};

const TZ_IANA: Record<TimeZoneKey, string> = {
    IST: "Asia/Kolkata",
    EST: "America/New_York",
    PST: "America/Los_Angeles",
    GMT: "Europe/London",
    AEST: "Australia/Sydney",
};

function formatRangeInTz(startUtc: Date, endUtc: Date, istDateIso: string, ianaTz: string): string {
    const timeFmt = new Intl.DateTimeFormat("en-US", {
        timeZone: ianaTz,
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
    });
    const dateIso = new Intl.DateTimeFormat("en-CA", {
        timeZone: ianaTz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(startUtc);

    const suffix = dateIso < istDateIso ? " (prev eve)" : dateIso > istDateIso ? " (next day)" : "";
    return `${timeFmt.format(startUtc)} – ${timeFmt.format(endUtc)}${suffix}`;
}

function buildTimesForBatch(timeSlot: string, durationMin: number): { startMin: number; times: Record<TimeZoneKey, string> } {
    try {
        const { hour, minute } = parseTimeSlot(timeSlot);
        const nowIst = istParts(new Date());
        const istDateIso = `${nowIst.year}-${String(nowIst.month1).padStart(2, "0")}-${String(nowIst.day).padStart(2, "0")}`;
        const startUtc = istToUtc(nowIst.year, nowIst.month1, nowIst.day, hour, minute);
        const endUtc = new Date(startUtc.getTime() + durationMin * 60_000);

        return {
            startMin: hour * 60 + minute,
            times: {
                IST: formatRangeInTz(startUtc, endUtc, istDateIso, TZ_IANA.IST),
                EST: formatRangeInTz(startUtc, endUtc, istDateIso, TZ_IANA.EST),
                PST: formatRangeInTz(startUtc, endUtc, istDateIso, TZ_IANA.PST),
                GMT: formatRangeInTz(startUtc, endUtc, istDateIso, TZ_IANA.GMT),
                AEST: formatRangeInTz(startUtc, endUtc, istDateIso, TZ_IANA.AEST),
            },
        };
    } catch {
        return {
            startMin: 24 * 60,
            times: {
                IST: timeSlot,
                EST: `${timeSlot} IST`,
                PST: `${timeSlot} IST`,
                GMT: `${timeSlot} IST`,
                AEST: `${timeSlot} IST`,
            },
        };
    }
}

export default async function EverydayYogaPage() {
    const [homeCms, rawBatches] = await Promise.all([
        getHomePageContent(),
        prisma.classBatch.findMany({
            where: { active: true, oneTime: false },
            include: { teacher: { select: { name: true } } },
        }),
    ]);

    const batches: EverydayBatch[] = rawBatches
        .map((b) => {
            const { startMin, times } = buildTimesForBatch(b.timeSlot, b.durationMin);
            const daysLabel = b.daysOfWeek.length ? b.daysOfWeek.join(", ") : "Daily";
            return {
                startMin,
                batch: {
                    id: b.id,
                    name: b.name,
                    planType: b.planType,
                    daysLabel,
                    durationMin: b.durationMin,
                    teacherName: b.teacher?.name ?? null,
                    times,
                } satisfies EverydayBatch,
            };
        })
        .sort((a, b) => a.startMin - b.startMin)
        .map((x) => x.batch);

    return (
        <EverydayYogaClient
            videoSrc={homeCms.class_video}
            videoTitle={homeCms.class_video_title}
            batches={batches}
        />
    );
}
