import { istToUtc } from "./class-schedule";

export const THERAPY_ASSESSMENT_PATH = "/yoga-therapy/intake";
export const THERAPY_CONSULTATION_PATH = "/dashboard/consultations";
export const THERAPY_CONSULTATION_GATE_PATH = "/yoga-therapy/start?intent=consultation";

export const THERAPY_ASSESSMENT_CTA = "Start Your Therapy Assessment";
export const THERAPY_CONSULTATION_CTA = "Book a Free 15-Minute Consultation";

export interface AuthDestinationBanner {
    title: string;
    detail: string;
}

export function getAuthDestinationBanner(from: string | null | undefined): AuthDestinationBanner | null {
    if (!from) return null;
    if (from.startsWith(THERAPY_ASSESSMENT_PATH)) {
        return {
            title: "Continuing to your Therapy Assessment",
            detail: "Log in or create a free account to complete your 5-minute health assessment. No payment or card is needed.",
        };
    }
    if (from.startsWith(THERAPY_CONSULTATION_PATH)) {
        return {
            title: "Continuing to your Free 15-Minute Consultation",
            detail: "Log in or create a free account to pick a time slot and receive your Google Meet link.",
        };
    }
    return null;
}

export function buildConsultationGateHref(isSignedIn: boolean): string {
    return isSignedIn ? THERAPY_CONSULTATION_PATH : THERAPY_CONSULTATION_GATE_PATH;
}

export function buildAssessmentHref(): string {
    return THERAPY_ASSESSMENT_PATH;
}

/**
 * Format an IST consultation slot ("YYYY-MM-DD", "08:00 AM - 08:45 AM") for both
 * Shakti studio time (IST) and a visitor's local time zone (such as America/New_York).
 */
export function formatConsultationSlotTimes(
    istDateStr: string,
    slot: string,
    visitorTimeZone: string = "Asia/Kolkata",
): { istLabel: string; localLabel: string | null } {
    const startPart = slot.split(/\s*[-–]\s*/)[0]?.trim() ?? slot;
    const match = istDateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const timeMatch = startPart.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!match || !timeMatch) {
        return { istLabel: `${startPart} IST`, localLabel: null };
    }

    let hour = Number(timeMatch[1]);
    const minute = Number(timeMatch[2]);
    const period = timeMatch[3].toUpperCase();
    if (period === "PM" && hour !== 12) hour += 12;
    if (period === "AM" && hour === 12) hour = 0;

    const instant = istToUtc(Number(match[1]), Number(match[2]), Number(match[3]), hour, minute);
    const istLabel = `${startPart} IST`;

    if (!visitorTimeZone || visitorTimeZone === "Asia/Kolkata" || visitorTimeZone === "Asia/Calcutta") {
        return { istLabel, localLabel: null };
    }

    try {
        const localFmt = new Intl.DateTimeFormat("en-US", {
            timeZone: visitorTimeZone,
            weekday: "short",
            day: "numeric",
            month: "short",
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
            timeZoneName: "short",
        });
        return { istLabel, localLabel: localFmt.format(instant) };
    } catch {
        return { istLabel, localLabel: null };
    }
}
