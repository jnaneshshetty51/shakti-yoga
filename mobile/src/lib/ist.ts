/**
 * IST (Asia/Kolkata, fixed +05:30, no DST) calendar-date helpers — mirrors
 * src/lib/class-schedule.ts's istParts()/istToUtc() on the backend by hand
 * rather than relying on Intl timeZone support, so mobile never disagrees
 * with the server (which stores every therapy slot/booking date as an IST
 * calendar day) about what day "today" or a picked date actually is.
 */

const IST_OFFSET_MIN = 5 * 60 + 30;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function istParts(d: Date) {
  const shifted = new Date(d.getTime() + IST_OFFSET_MIN * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month1: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: DAY_NAMES[shifted.getUTCDay()],
  };
}

/** "YYYY-MM-DD" IST calendar date — the exact format /api/therapy/slots and /api/bookings expect. */
export function istYmd(d: Date): string {
  const { year, month1, day } = istParts(d);
  return `${year}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Preserve the studio's slot string for the API; convert only the displayed start time. */
export function describeIstSlot(date: string, slot: string, timeZone?: string): { studio: string; local: string | null } {
  const match = slot.match(/^\s*(\d{1,2}):(\d{2})\s*(AM|PM)\b/i);
  const studio = `${slot} IST`;
  if (!match || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { studio, local: null };
  const hour = Number(match[1]) % 12 + (match[3].toUpperCase() === "PM" ? 12 : 0);
  const time = new Date(`${date}T${String(hour).padStart(2, "0")}:${match[2]}:00+05:30`);
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!Number.isFinite(time.getTime()) || !zone || zone === "Asia/Kolkata" || zone === "Asia/Calcutta") return { studio, local: null };
  try {
    const local = new Intl.DateTimeFormat("en", { timeZone: zone, weekday: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }).format(time);
    return { studio, local: `${local} in your time zone (start)` };
  } catch {
    return { studio, local: null };
  }
}
