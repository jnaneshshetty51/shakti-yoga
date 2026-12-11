/**
 * Client-side mirror of the server's session-time rendering (lib/timezone.ts):
 * "Mon, 15 Dec · 09:00 IST" style, with DST applied for real zones. The API
 * already returns a ready `localDate` per session; these helpers format
 * anything the API doesn't (timestamps, headings) from the raw ISO instant.
 */

const ZONES: Record<string, string> = {
  IST: "Asia/Kolkata",
  PST: "America/Los_Angeles",
  PDT: "America/Los_Angeles",
  MST: "America/Denver",
  MDT: "America/Denver",
  CST: "America/Chicago",
  CDT: "America/Chicago",
  EST: "America/New_York",
  EDT: "America/New_York",
  GMT: "UTC",
  UTC: "UTC",
  CET: "Europe/Paris",
  CEST: "Europe/Paris",
  BST: "Europe/London",
  GST: "Asia/Dubai",
  SGT: "Asia/Singapore",
  HKT: "Asia/Hong_Kong",
  JST: "Asia/Tokyo",
  AEST: "Australia/Sydney",
  AEDT: "Australia/Sydney",
  NZST: "Pacific/Auckland",
  NZDT: "Pacific/Auckland",
};

export function ianaZoneFor(timezone: string | null | undefined): string {
  const code = (timezone ?? "").trim();
  if (code.includes("/")) return code;
  return ZONES[code.toUpperCase()] ?? "Asia/Kolkata";
}

/** "Mon, 15 Dec · 09:00" in the member's zone. */
export function formatSessionLocal(iso: string, timezone: string | null | undefined): string {
  const zone = ianaZoneFor(timezone);
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(iso));
    const pick = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${pick("weekday")}, ${pick("day")} ${pick("month")} · ${pick("hour")}:${pick("minute")}`;
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}
