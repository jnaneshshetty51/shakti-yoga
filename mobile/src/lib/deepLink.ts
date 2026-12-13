import * as Linking from "expo-linking";

const PUBLIC_ROUTES = new Set([
  "/info/everyday", "/info/therapy", "/book-consult", "/family", "/contact", "/faq", "/events", "/updates",
  "/testimonials", "/practices", "/events/[id]", "/practice/[id]", "/content/[id]",
]);

export function isPublicRoute(path: string): boolean {
  const clean = path.split(/[?#]/)[0];
  return PUBLIC_ROUTES.has(clean) || /^\/(events|practice|content)\/[^/]+$/.test(clean);
}

/**
 * Map a backend notification `data.url` (web-style paths like "/post/abc" or
 * "/dashboard/billing") to a route in this app. Everything unknown falls back
 * to the home tab.
 */
export function resolveNotificationPath(url?: string | null): string {
  if (!url) return "/(tabs)";
  const clean = url.split(/[?#]/)[0].replace(/\/+$/, "") || "/";

  const content = clean.match(/^\/(?:reel|post|content|announcement)\/([^/]+)$/);
  if (content) return `/content/${content[1]}`;

  if (/^\/(events|practice|community)\/[^/]+$/.test(clean) || PUBLIC_ROUTES.has(clean)) return clean;

  const map: Record<string, string> = {
    "/dashboard": "/(tabs)",
    "/dashboard/classes": "/(tabs)/classes",
    "/dashboard/progress": "/(tabs)/progress",
    "/dashboard/billing": "/membership",
    "/dashboard/support": "/support",
    "/dashboard/certificates": "/certificates",
    "/dashboard/activity": "/activity",
    "/dashboard/therapy": "/therapy",
    "/dashboard/therapy/schedule": "/therapy",
    "/dashboard/therapy/notes": "/therapy",
    "/dashboard/refer": "/refer",
    "/dashboard/family": "/family",
    "/activity": "/activity",
    "/progress": "/(tabs)/progress",
    "/habits": "/habits",
    "/updates": "/updates",
    "/membership": "/membership",
    "/subscribe": "/subscribe",
  };
  return map[clean] ?? "/(tabs)";
}

/**
 * Map an incoming URL the OS handed the app — a Universal/App Link tap
 * (https://shaktiyoga.in/...) or the custom shaktiyoga:// scheme — to a route
 * in this app. For a two-slash custom link such as shaktiyoga://content/id,
 * the URL parser returns "content" as the hostname.
 *
 * /r/:code and /reset-password carry information a plain path can't (the
 * referral code, the reset token) and both are meant for a signed-out
 * visitor, so they're handled explicitly here rather than through
 * resolveNotificationPath's simple path map.
 */
export function resolveIncomingUrl(url: string): string {
  try {
    const { hostname, path, queryParams, scheme } = Linking.parse(url);
    const segments = [scheme === "shaktiyoga" ? hostname : null, path].filter(Boolean);
    const clean = `/${segments.join("/")}`.replace(/\/+$/, "") || "/";

    const referral = clean.match(/^\/r\/([^/]+)$/);
    if (referral) return `/(auth)/signup?ref=${encodeURIComponent(referral[1])}`;

    if (clean === "/reset-password") {
      const token = queryParams?.token;
      const raw = Array.isArray(token) ? token[0] : token;
      return raw ? `/(auth)/reset-password?token=${encodeURIComponent(raw)}` : "/(auth)/reset-password";
    }

    return resolveNotificationPath(clean);
  } catch {
    return "/(tabs)";
  }
}

/** Paths meant for a signed-out visitor — navigate immediately instead of
 *  queuing behind login, since queuing would mean they'd have to already be
 *  logged in for a signup/reset link to ever go anywhere. */
export function isPublicAuthPath(path: string): boolean {
  return path.startsWith("/(auth)/");
}
