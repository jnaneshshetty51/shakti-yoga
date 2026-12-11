const SYMBOL: Record<string, string> = { INR: "₹", USD: "$" };
// ₹ reads as 1,00,000 and $ as 100,000; a phone set to some third locale would
// otherwise group one price as "100 000,00" on a screen that also says "₹1,000".
const GROUPING: Record<string, string> = { INR: "en-IN", USD: "en-US" };

export function formatPrice(amount: number, currency: string): string {
  if (amount <= 0) return "Free";
  const symbol = SYMBOL[currency] ?? `${currency} `;
  return `${symbol}${amount.toLocaleString(GROUPING[currency] ?? "en-US")}`;
}

/** "Starts in 32 min" / "Starts in 2h 18m"; once it has begun, "In progress". */
export function timeUntil(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "In progress";
  const mins = Math.round(diffMs / 60_000);
  if (mins < 60) return `Starts in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `Starts in ${h}h ${m}m`;
}

export function formatClassTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: true });
}

export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}
