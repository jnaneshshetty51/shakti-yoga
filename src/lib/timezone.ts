/**
 * The app stores a fixed named offset per user (see the `timezone` field on
 * User, and the TIMEZONES list in the register routes) rather than an IANA
 * zone — so no DST transitions, just a constant UTC offset chosen at signup.
 * This is the single source of truth for those offsets, used anywhere a
 * "calendar day" needs to match the user's own day, not the server's UTC day.
 */
const OFFSET_MINUTES: Record<string, number> = {
    IST: 5 * 60 + 30,
    PST: -8 * 60,
    EST: -5 * 60,
    CST: -6 * 60,
    MST: -7 * 60,
    GMT: 0,
    CET: 1 * 60,
    AEDT: 11 * 60,
    AEST: 10 * 60,
    NZDT: 13 * 60,
};

/** UTC offset in minutes for a stored timezone code; defaults to IST (the app default) for anything unrecognized. */
export function offsetMinutesFor(timezone: string | null | undefined): number {
    return OFFSET_MINUTES[timezone ?? ''] ?? OFFSET_MINUTES.IST;
}

/** "YYYY-MM-DD" for this instant in the given timezone — the day-bucketing key for streaks, "today", etc. */
export function localDayKey(date: Date, timezone: string | null | undefined): string {
    const shifted = new Date(date.getTime() + offsetMinutesFor(timezone) * 60_000);
    return shifted.toISOString().slice(0, 10);
}

/**
 * Session display uses real IANA zones (below) so a member in a DST country
 * sees the correct clock time when their offset changes — day bucketing above
 * keeps the fixed offset so streaks don't jump by an hour.
 */
const IANA_ZONES: Record<string, string> = {
    IST: 'Asia/Kolkata',
    PST: 'America/Los_Angeles',
    PDT: 'America/Los_Angeles',
    MST: 'America/Denver',
    MDT: 'America/Denver',
    CST: 'America/Chicago',
    CDT: 'America/Chicago',
    EST: 'America/New_York',
    EDT: 'America/New_York',
    GMT: 'UTC',
    UTC: 'UTC',
    CET: 'Europe/Paris',
    CEST: 'Europe/Paris',
    BST: 'Europe/London',
    GST: 'Asia/Dubai',
    SGT: 'Asia/Singapore',
    HKT: 'Asia/Hong_Kong',
    JST: 'Asia/Tokyo',
    AEST: 'Australia/Sydney',
    AEDT: 'Australia/Sydney',
    NZST: 'Pacific/Auckland',
    NZDT: 'Pacific/Auckland',
};

/** The IANA zone a member's stored timezone code maps to (IST/Asia/Kolkata fallback). */
export function ianaZoneFor(timezone: string | null | undefined): string {
    const code = (timezone ?? '').trim();
    if (code.includes('/')) return code; // already an IANA zone
    return IANA_ZONES[code.toUpperCase()] ?? 'Asia/Kolkata';
}

/** "Mon, 15 Dec · 09:00 IST" for a session instant, rendered in the member's zone with DST applied. */
export function formatSessionDateTime(date: Date, timezone: string | null | undefined): string {
    const zone = ianaZoneFor(timezone);
    try {
        const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: zone,
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            timeZoneName: 'short',
        }).formatToParts(date);
        const pick = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
        return `${pick('weekday')}, ${pick('day')} ${pick('month')} · ${pick('hour')}:${pick('minute')} ${pick('timeZoneName')}`;
    } catch {
        return date.toISOString().slice(0, 16).replace('T', ' ');
    }
}

/** Short zone label for headings, e.g. "IST" or "PST". */
export function zoneLabel(timezone: string | null | undefined): string {
    const code = (timezone ?? '').trim();
    return code || 'IST';
}
