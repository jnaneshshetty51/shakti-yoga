/**
 * Pure schedule formatting, timezone conversions, and plan/batch compatibility helpers.
 * Safe to import from client components, server routes, and Node unit tests (no DB imports).
 */

export type TimeZoneKey = 'IST' | 'LONDON' | 'EUROPE' | 'SYDNEY' | 'BRISBANE' | 'EST' | 'PST';

export interface ZoneScheduleEntry {
    time: string;
    tzShort: string;
    tzLong: string;
    daysLabel: string;
    iana: string;
}

export interface EverydayBatch {
    id: string;
    name: string;
    planType: string;
    durationMin: number;
    teacherName: string | null;
    daysOfWeek?: string[];
    timeSlot?: string;
    schedule: Record<TimeZoneKey, ZoneScheduleEntry>;
}

export const TZ_IANA: Record<TimeZoneKey, string> = {
    IST: 'Asia/Kolkata',
    LONDON: 'Europe/London',
    EUROPE: 'Europe/Paris',
    SYDNEY: 'Australia/Sydney',
    BRISBANE: 'Australia/Brisbane',
    EST: 'America/New_York',
    PST: 'America/Los_Angeles',
};

export const TIMEZONE_LABELS: Record<
    TimeZoneKey,
    { name: string; shortLabel: string; region: string; iana: string }
> = {
    IST: {
        name: 'India (IST)',
        shortLabel: 'IST',
        region: 'India · Mumbai, Bengaluru',
        iana: 'Asia/Kolkata',
    },
    LONDON: {
        name: 'London',
        shortLabel: 'London',
        region: 'London, Dublin',
        iana: 'Europe/London',
    },
    EUROPE: {
        name: 'Paris / Berlin',
        shortLabel: 'Paris/Berlin',
        region: 'Paris, Berlin, Amsterdam',
        iana: 'Europe/Paris',
    },
    SYDNEY: {
        name: 'Sydney / Melbourne',
        shortLabel: 'Sydney/Melb',
        region: 'Sydney, Melbourne, Canberra',
        iana: 'Australia/Sydney',
    },
    BRISBANE: {
        name: 'Brisbane',
        shortLabel: 'Brisbane',
        region: 'Brisbane, Queensland',
        iana: 'Australia/Brisbane',
    },
    EST: {
        name: 'US East · New York',
        shortLabel: 'New York',
        region: 'New York, Toronto, Atlanta',
        iana: 'America/New_York',
    },
    PST: {
        name: 'US West · Los Angeles',
        shortLabel: 'Los Angeles',
        region: 'Los Angeles, Vancouver, Seattle',
        iana: 'America/Los_Angeles',
    },
};

const IST_OFFSET_MIN = 5 * 60 + 30;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function normalizeTimeZoneKey(value: string | null | undefined): TimeZoneKey | null {
    if (!value) return null;
    const upper = value.trim().toUpperCase();
    if (upper === 'GMT') return 'LONDON';
    if (upper === 'AEST') return 'SYDNEY';
    if (
        upper === 'IST' ||
        upper === 'LONDON' ||
        upper === 'EUROPE' ||
        upper === 'SYDNEY' ||
        upper === 'BRISBANE' ||
        upper === 'EST' ||
        upper === 'PST'
    ) {
        return upper as TimeZoneKey;
    }
    return null;
}

export function isTimeZoneKey(value: string | null | undefined): value is TimeZoneKey {
    return (
        value === 'IST' ||
        value === 'LONDON' ||
        value === 'EUROPE' ||
        value === 'SYDNEY' ||
        value === 'BRISBANE' ||
        value === 'EST' ||
        value === 'PST'
    );
}

/** Match an IANA timezone ID to a curated preset key when known, otherwise null. */
export function matchPresetTimeZoneKey(iana?: string | null): TimeZoneKey | null {
    if (!iana) return null;
    const z = iana.trim();
    if (/Kolkata|Calcutta|Asia\/India/i.test(z)) return 'IST';
    if (/Brisbane|Lindeman|Queensland/i.test(z)) return 'BRISBANE';
    if (/Sydney|Melbourne|Hobart|Currie|Canberra|Australia\//i.test(z)) return 'SYDNEY';
    if (/London|Dublin|Belfast|Edinburgh|Guernsey|Jersey|Isle_of_Man/i.test(z)) return 'LONDON';
    if (/Paris|Berlin|Amsterdam|Brussels|Madrid|Rome|Vienna|Zurich|Warsaw|Prague|Stockholm|Copenhagen|Oslo|Europe\//i.test(z)) return 'EUROPE';
    if (/New_York|Toronto|Detroit|Indiana|Montreal|Eastern/i.test(z)) return 'EST';
    if (/Los_Angeles|Vancouver|Tijuana|Pacific/i.test(z)) return 'PST';
    return null;
}

export function inferTimeZoneFromIana(iana?: string | null): TimeZoneKey {
    return matchPresetTimeZoneKey(iana) ?? 'IST';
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

function localeForZone(zone: string): string {
    if (zone.startsWith('Europe/')) return 'en-GB';
    if (zone.startsWith('Australia/')) return 'en-AU';
    if (zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta') return 'en-IN';
    return 'en-US';
}

const WORKERD_TZ_NAMES: Record<
    string,
    { stdOffset: string; stdShort: string; stdLong: string; dstOffset?: string; dstShort?: string; dstLong?: string }
> = {
    'Europe/London': {
        stdOffset: 'GMT',
        stdShort: 'GMT',
        stdLong: 'Greenwich Mean Time',
        dstOffset: 'GMT+1',
        dstShort: 'BST',
        dstLong: 'British Summer Time',
    },
    'Europe/Paris': {
        stdOffset: 'GMT+1',
        stdShort: 'CET',
        stdLong: 'Central European Standard Time',
        dstOffset: 'GMT+2',
        dstShort: 'CEST',
        dstLong: 'Central European Summer Time',
    },
    'Europe/Berlin': {
        stdOffset: 'GMT+1',
        stdShort: 'CET',
        stdLong: 'Central European Standard Time',
        dstOffset: 'GMT+2',
        dstShort: 'CEST',
        dstLong: 'Central European Summer Time',
    },
    'Australia/Sydney': {
        stdOffset: 'GMT+10',
        stdShort: 'AEST',
        stdLong: 'Australian Eastern Standard Time',
        dstOffset: 'GMT+11',
        dstShort: 'AEDT',
        dstLong: 'Australian Eastern Daylight Time',
    },
    'Australia/Melbourne': {
        stdOffset: 'GMT+10',
        stdShort: 'AEST',
        stdLong: 'Australian Eastern Standard Time',
        dstOffset: 'GMT+11',
        dstShort: 'AEDT',
        dstLong: 'Australian Eastern Daylight Time',
    },
    'Australia/Brisbane': {
        stdOffset: 'GMT+10',
        stdShort: 'AEST',
        stdLong: 'Australian Eastern Standard Time',
    },
};

function offsetKey(at: Date, zone: string): string | null {
    try {
        const part = new Intl.DateTimeFormat('en-US', {
            timeZone: zone,
            timeZoneName: 'shortOffset',
        })
            .formatToParts(at)
            .find((p) => p.type === 'timeZoneName')?.value;
        return part || null;
    } catch {
        return null;
    }
}

function resolveWorkerdFallback(at: Date, zone: string, kind: 'short' | 'long'): string | null {
    const spec = WORKERD_TZ_NAMES[zone];
    if (!spec) return null;
    const off = offsetKey(at, zone);
    if (!off) return null;
    if (spec.dstOffset && off === spec.dstOffset) {
        return kind === 'short' ? spec.dstShort! : spec.dstLong!;
    }
    if (off === spec.stdOffset || (spec.stdOffset === 'GMT' && off === 'GMT+0')) {
        return kind === 'short' ? spec.stdShort : spec.stdLong;
    }
    return null;
}

function zoneShortName(at: Date, zone: string): string {
    try {
        const part = new Intl.DateTimeFormat(localeForZone(zone), {
            timeZone: zone,
            timeZoneName: 'short',
        })
            .formatToParts(at)
            .find((p) => p.type === 'timeZoneName')?.value;
        if (part && !/^GMT(?:[+-]\d+)?$/.test(part)) return part;
        return resolveWorkerdFallback(at, zone, 'short') ?? part ?? zone;
    } catch {
        return zone;
    }
}

function zoneLongName(at: Date, zone: string): string {
    try {
        const part = new Intl.DateTimeFormat('en-US', {
            timeZone: zone,
            timeZoneName: 'long',
        })
            .formatToParts(at)
            .find((p) => p.type === 'timeZoneName')?.value;
        if (part && !/^GMT[+-]/.test(part)) return part;
        return resolveWorkerdFallback(at, zone, 'long') ?? part ?? zone;
    } catch {
        return zone;
    }
}

function findNextClassIstDate(
    refIst: { year: number; month1: number; day: number; weekday: string },
    days: string[],
) {
    const expanded = expandWeekdayTokens(days).filter((d) =>
        (DAY_NAMES as readonly string[]).includes(d),
    );
    if (expanded.length === 0 || expanded.includes(refIst.weekday)) {
        return refIst;
    }
    const baseUtcNoon = Date.UTC(refIst.year, refIst.month1 - 1, refIst.day, 12, 0);
    for (let offset = 1; offset <= 6; offset++) {
        const candidate = istParts(new Date(baseUtcNoon + offset * 86_400_000));
        if (expanded.includes(candidate.weekday)) {
            return candidate;
        }
    }
    return refIst;
}

function zoneSchedule(startUtc: Date, endUtc: Date, zone: string, days: string[]): ZoneScheduleEntry {
    const format = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
    });
    const shift = Math.round((localDayStamp(startUtc, zone) - localDayStamp(startUtc, TZ_IANA.IST)) / 86_400_000);
    const daySuffix = shift < 0 ? ' (prev eve)' : shift > 0 ? ' (next day)' : '';
    const overnight = localDayStamp(endUtc, zone) !== localDayStamp(startUtc, zone);
    const suffix = overnight
        ? shift < 0
            ? ' (prev eve · ends next day)'
            : shift > 0
                ? ' (next day · ends day after)'
                : ' (ends next day)'
        : daySuffix;
    return {
        time: `${format.format(startUtc)} – ${format.format(endUtc)}${suffix}`,
        tzShort: zoneShortName(startUtc, zone),
        tzLong: zoneLongName(startUtc, zone),
        daysLabel: localWeekdays(days, shift),
        iana: zone,
    };
}

export function buildScheduleForIanaZone(
    timeSlot: string,
    durationMin: number,
    days: string[],
    ianaZone: string,
    referenceDate: Date = new Date(),
): ZoneScheduleEntry {
    try {
        const { hour, minute } = parseTimeSlot(timeSlot);
        const classIst = findNextClassIstDate(istParts(referenceDate), days);
        const startUtc = istToUtc(classIst.year, classIst.month1, classIst.day, hour, minute);
        const endUtc = new Date(startUtc.getTime() + durationMin * 60_000);
        return zoneSchedule(startUtc, endUtc, ianaZone, days);
    } catch {
        return {
            time: `${timeSlot} (IST)`,
            tzShort: 'IST',
            tzLong: 'India Standard Time',
            daysLabel: localWeekdays(days, 0),
            iana: ianaZone,
        };
    }
}

export function buildTimesForBatch(
    timeSlot: string,
    durationMin: number,
    days: string[],
    referenceDate: Date = new Date(),
) {
    try {
        const { hour, minute } = parseTimeSlot(timeSlot);
        const classIst = findNextClassIstDate(istParts(referenceDate), days);
        const startUtc = istToUtc(classIst.year, classIst.month1, classIst.day, hour, minute);
        const endUtc = new Date(startUtc.getTime() + durationMin * 60_000);
        const entry = (key: TimeZoneKey) => zoneSchedule(startUtc, endUtc, TZ_IANA[key], days);

        return {
            startMin: hour * 60 + minute,
            schedule: {
                IST: entry('IST'),
                LONDON: entry('LONDON'),
                EUROPE: entry('EUROPE'),
                SYDNEY: entry('SYDNEY'),
                BRISBANE: entry('BRISBANE'),
                EST: entry('EST'),
                PST: entry('PST'),
            },
        };
    } catch {
        const fallback = (key: TimeZoneKey): ZoneScheduleEntry => ({
            time: `${timeSlot} (IST)`,
            tzShort: 'IST',
            tzLong: 'India Standard Time',
            daysLabel: localWeekdays(days, 0),
            iana: TZ_IANA[key],
        });
        return {
            startMin: 24 * 60,
            schedule: {
                IST: fallback('IST'),
                LONDON: fallback('LONDON'),
                EUROPE: fallback('EUROPE'),
                SYDNEY: fallback('SYDNEY'),
                BRISBANE: fallback('BRISBANE'),
                EST: fallback('EST'),
                PST: fallback('PST'),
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
