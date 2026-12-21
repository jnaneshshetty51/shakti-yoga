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

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function localDayStamp(at: Date, zone: string): number {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        year: "numeric",
        month: "numeric",
        day: "numeric",
    }).formatToParts(at);
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return Date.UTC(value("year"), value("month") - 1, value("day"));
}

function shiftWeekday(token: string, shift: number): string {
    const idx = WEEKDAYS.findIndex((d) => d.toLowerCase() === token.trim().slice(0, 3).toLowerCase());
    return idx < 0 ? token : WEEKDAYS[(idx + shift + 7) % 7];
}

function localWeekdays(days: string[], dayShift: number): string {
    if (!days.length) return "Daily";
    return days
        .map((day) => {
            const range = day.trim().match(/^([A-Za-z]{3})\s*[-–—]\s*([A-Za-z]{3})$/);
            if (range) return `${shiftWeekday(range[1], dayShift)}–${shiftWeekday(range[2], dayShift)}`;
            return shiftWeekday(day, dayShift);
        })
        .join(", ");
}

function zoneSchedule(startUtc: Date, endUtc: Date, zone: string, days: string[]) {
    const format = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
    });
    const shift = Math.round((localDayStamp(startUtc, zone) - localDayStamp(startUtc, TZ_IANA.IST)) / 86_400_000);
    const daySuffix = shift < 0 ? " (prev eve)" : shift > 0 ? " (next day)" : "";
    const overnight = localDayStamp(endUtc, zone) !== localDayStamp(startUtc, zone);
    return {
        time: `${format.format(startUtc)} – ${format.format(endUtc)}${overnight ? " (ends next day)" : daySuffix}`,
        daysLabel: localWeekdays(days, shift),
    };
}

function buildTimesForBatch(timeSlot: string, durationMin: number, days: string[]) {
    try {
        const { hour, minute } = parseTimeSlot(timeSlot);
        const nowIst = istParts(new Date());
        const startUtc = istToUtc(nowIst.year, nowIst.month1, nowIst.day, hour, minute);
        const endUtc = new Date(startUtc.getTime() + durationMin * 60_000);
        const entry = (key: TimeZoneKey) => zoneSchedule(startUtc, endUtc, TZ_IANA[key], days);

        return {
            startMin: hour * 60 + minute,
            schedule: {
                IST: entry("IST"),
                EST: entry("EST"),
                PST: entry("PST"),
                GMT: entry("GMT"),
                AEST: entry("AEST"),
            },
        };
    } catch {
        const fallback = { time: `${timeSlot} (IST)`, daysLabel: localWeekdays(days, 0) };
        return {
            startMin: 24 * 60,
            schedule: {
                IST: fallback,
                EST: fallback,
                PST: fallback,
                GMT: fallback,
                AEST: fallback,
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
            const { startMin, schedule } = buildTimesForBatch(b.timeSlot, b.durationMin, b.daysOfWeek);
            return {
                startMin,
                batch: {
                    id: b.id,
                    name: b.name,
                    planType: b.planType,
                    durationMin: b.durationMin,
                    teacherName: b.teacher?.name ?? null,
                    schedule,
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
