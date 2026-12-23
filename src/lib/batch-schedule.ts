/**
 * Pure schedule formatting, timezone conversions, and plan/batch compatibility helpers.
 * Safe to import from client components, server routes, and Node unit tests (no DB imports).
 */

export type TimeZoneKey = 'IST' | 'EST' | 'PST' | 'GMT' | 'AEST';

export interface EverydayBatch {
    id: string;
    name: string;
    planType: string;
    durationMin: number;
    teacherName: string | null;
    schedule: Record<TimeZoneKey, { time: string; daysLabel: string }>;
}

export const TZ_IANA: Record<TimeZoneKey, string> = {
    IST: 'Asia/Kolkata',
    EST: 'America/New_York',
    PST: 'America/Los_Angeles',
    GMT: 'Europe/London',
    AEST: 'Australia/Sydney',
};

export const TIMEZONE_LABELS: Record<TimeZoneKey, { name: string; region: string }> = {
    IST: { name: 'India (IST)', region: 'India Standard Time (UTC+5:30)' },
    EST: { name: 'US East (EST/EDT)', region: 'New York, Toronto, Atlanta' },
    PST: { name: 'US West (PST/PDT)', region: 'California, Vancouver, Seattle' },
    GMT: { name: 'UK & Europe (GMT/BST)', region: 'London, Dublin, Western Europe' },
    AEST: { name: 'Australia (AEST/AEDT)', region: 'Sydney, Melbourne, Brisbane' },
};

const IST_OFFSET_MIN = 5 * 60 + 30;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function isTimeZoneKey(value: string | null | undefined): value is TimeZoneKey {
    return value === 'IST' || value === 'EST' || value === 'PST' || value === 'GMT' || value === 'AEST';
}

export function inferTimeZoneFromIana(iana?: string | null): TimeZoneKey {
    if (!iana) return 'IST';
    const z = iana.trim();
    if (/New_York|Toronto|Detroit|Indiana|Montreal|Eastern/i.test(z)) return 'EST';
    if (/Los_Angeles|Vancouver|Tijuana|Pacific/i.test(z)) return 'PST';
    if (/London|Dublin|Lisbon|Europe\//i.test(z)) return 'GMT';
    if (/Sydney|Melbourne|Brisbane|Hobart|Australia\//i.test(z)) return 'AEST';
    return 'IST';
}

/**
 * Parse a "06:30 AM" / "6:00 PM" / "18:30" / "6 PM" time-slot string into { hour, minute } (24h in IST).
 */
export function parseTimeSlot(slot: string): { hour: number; minute: number } {
    if (!slot || typeof slot !== 'string') {
        throw new Error('Time slot must be a non-empty string');
    }
    const parts = slot.trim().split(/[-–—]/);
    let trimmed = parts[0].trim();
    const endPart = parts[1]?.trim() || '';

    if (!/(AM|PM)/i.test(trimmed) && /(AM|PM)/i.test(endPart)) {
        const ampmMatch = endPart.match(/(AM|PM)/i);
        if (ampmMatch) {
            trimmed = `${trimmed} ${ampmMatch[1]}`;
        }
    }

    const m1 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?(?:\s+[A-Za-z]{2,4})?$/i);
    if (m1) {
        let hour = parseInt(m1[1], 10);
        const minute = parseInt(m1[2], 10);
        const ampm = m1[3]?.toUpperCase();

        if (ampm === 'PM' && hour !== 12) hour += 12;
        if (ampm === 'AM' && hour === 12) hour = 0;

        if (hour >= 0 && hour < 24 && minute >= 0 && minute < 60) {
            return { hour, minute };
        }
    }

    const m2 = trimmed.match(/^(\d{1,2})\s*(AM|PM)(?:\s+[A-Za-z]{2,4})?$/i);
    if (m2) {
        let hour = parseInt(m2[1], 10);
        const ampm = m2[2].toUpperCase();
        if (ampm === 'PM' && hour !== 12) hour += 12;
        if (ampm === 'AM' && hour === 12) hour = 0;

        if (hour >= 0 && hour < 24) {
            return { hour, minute: 0 };
        }
    }

    throw new Error(`Unrecognised time slot: "${slot}"`);
}

/** Format a Date cleanly to match Prisma's `@prisma/adapter-d1` ISO `+00:00` representation. */
export function toD1DateString(date: Date): string {
    return date.toISOString().replace(/Z$/, '+00:00');
}

/** The UTC instant for a given IST wall-clock date + time. */
export function istToUtc(year: number, month1: number, day: number, hour: number, minute: number): Date {
    return new Date(Date.UTC(year, month1 - 1, day, hour, minute) - IST_OFFSET_MIN * 60_000);
}

/** IST calendar parts (year, month 1-indexed, day, weekday short name) for a UTC instant. */
export function istParts(instant: Date) {
    const shifted = new Date(instant.getTime() + IST_OFFSET_MIN * 60_000);
    return {
        year: shifted.getUTCFullYear(),
        month1: shifted.getUTCMonth() + 1,
        day: shifted.getUTCDate(),
        weekday: DAY_NAMES[shifted.getUTCDay()],
    };
}

function localDayStamp(at: Date, zone: string): number {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
    }).formatToParts(at);
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return Date.UTC(value('year'), value('month') - 1, value('day'));
}

function shiftWeekday(token: string, shift: number): string {
    const idx = DAY_NAMES.findIndex((d) => d.toLowerCase() === token.trim().slice(0, 3).toLowerCase());
    return idx < 0 ? token : DAY_NAMES[(idx + shift + 7) % 7];
}

/**
 * Expand weekday tokens & ranges ("Mon-Fri", "Mon–Fri", "Mon,Wed,Fri", "Monday")
 * into canonical 3-letter IST weekday names (`Sun`..`Sat`).
 */
export function expandWeekdayTokens(raw: string | string[]): string[] {
    const parts = Array.isArray(raw)
        ? raw.flatMap((entry) => String(entry ?? '').split(/[,;\n]/))
        : String(raw ?? '').split(/[,;\n]/);

    const out: string[] = [];
    const pushDay = (d: string) => {
        if (!out.includes(d)) out.push(d);
    };

    for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) continue;

        const range = trimmed.match(/^([A-Za-z]+)\s*[-–—]\s*([A-Za-z]+)$/);
        if (range) {
            const startIdx = DAY_NAMES.findIndex((d) => d.toLowerCase() === range[1].slice(0, 3).toLowerCase());
            const endIdx = DAY_NAMES.findIndex((d) => d.toLowerCase() === range[2].slice(0, 3).toLowerCase());
            if (startIdx >= 0 && endIdx >= 0) {
                let idx = startIdx;
                for (let steps = 0; steps < 7; steps++) {
                    pushDay(DAY_NAMES[idx]);
                    if (idx === endIdx) break;
                    idx = (idx + 1) % 7;
                }
                continue;
            }
        }

        const singleIdx = DAY_NAMES.findIndex((d) => d.toLowerCase() === trimmed.slice(0, 3).toLowerCase());
        if (singleIdx >= 0) {
            pushDay(DAY_NAMES[singleIdx]);
        } else {
            pushDay(trimmed);
        }
    }
    return out;
}

export function localWeekdays(days: string[], dayShift: number): string {
    if (!days.length) return 'Daily';
    return days
        .map((day) => {
            const range = day.trim().match(/^([A-Za-z]{3})\s*[-–—]\s*([A-Za-z]{3})$/);
            if (range) return `${shiftWeekday(range[1], dayShift)}–${shiftWeekday(range[2], dayShift)}`;
            return shiftWeekday(day, dayShift);
        })
        .join(', ');
}

function zoneSchedule(startUtc: Date, endUtc: Date, zone: string, days: string[]) {
    const format = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
    });
    const shift = Math.round((localDayStamp(startUtc, zone) - localDayStamp(startUtc, TZ_IANA.IST)) / 86_400_000);
    const daySuffix = shift < 0 ? ' (prev eve)' : shift > 0 ? ' (next day)' : '';
    const overnight = localDayStamp(endUtc, zone) !== localDayStamp(startUtc, zone);
    return {
        time: `${format.format(startUtc)} – ${format.format(endUtc)}${overnight ? ' (ends next day)' : daySuffix}`,
        daysLabel: localWeekdays(days, shift),
    };
}

export function buildTimesForBatch(
    timeSlot: string,
    durationMin: number,
    days: string[],
    referenceDate: Date = new Date(),
) {
    try {
        const { hour, minute } = parseTimeSlot(timeSlot);
        const refIst = istParts(referenceDate);
        const startUtc = istToUtc(refIst.year, refIst.month1, refIst.day, hour, minute);
        const endUtc = new Date(startUtc.getTime() + durationMin * 60_000);
        const entry = (key: TimeZoneKey) => zoneSchedule(startUtc, endUtc, TZ_IANA[key], days);

        return {
            startMin: hour * 60 + minute,
            schedule: {
                IST: entry('IST'),
                EST: entry('EST'),
                PST: entry('PST'),
                GMT: entry('GMT'),
                AEST: entry('AEST'),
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

export function allowedBatchPlanTypes(planKey: string): string[] {
    switch (planKey) {
        case 'everyday':
        case 'everyday_annual':
            return ['EVERYDAY_YOGA'];
        case 'family':
        case 'family_annual':
            return ['EVERYDAY_YOGA', 'FAMILY'];
        case 'starter':
            return ['EVERYDAY_YOGA', 'STARTER'];
        case 'trial':
            return ['EVERYDAY_YOGA', 'TRIAL'];
        case 'therapy':
        case 'therapy_annual':
        default:
            return [];
    }
}

export function defaultPlanKeyForBatchType(planType: string): string {
    switch (planType) {
        case 'FAMILY':
            return 'family';
        case 'STARTER':
            return 'starter';
        case 'TRIAL':
            return 'trial';
        case 'EVERYDAY_YOGA':
        default:
            return 'everyday';
    }
}

export function checkoutHrefForBatch(
    batchId: string,
    planType: string,
    tz: TimeZoneKey = 'IST',
): string {
    const params = new URLSearchParams({
        plan: defaultPlanKeyForBatchType(planType),
        batch: batchId,
        tz,
    });
    return `/checkout?${params.toString()}`;
}
