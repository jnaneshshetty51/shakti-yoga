// Fixed-window rate limiter shared by every Worker isolate, stored in the
// RateLimit table in D1. One upsert statement both resets an expired window
// and counts the hit, so concurrent requests can't race past the limit.

import { getDb } from '@/lib/prisma';

const UPSERT = `
INSERT INTO "RateLimit" ("key", "count", "resetAt") VALUES (?1, 1, ?2 + ?3)
ON CONFLICT ("key") DO UPDATE SET
    "count"   = CASE WHEN "resetAt" <= ?2 THEN 1 ELSE "count" + 1 END,
    "resetAt" = CASE WHEN "resetAt" <= ?2 THEN ?2 + ?3 ELSE "resetAt" END
RETURNING "count", "resetAt"`;

/**
 * Fixed-window rate limit, keyed by caller-supplied string (e.g. `login:${ip}`).
 * If D1 errors, the request is allowed: a limiter outage should degrade
 * limits, not take down login/signup/checkout.
 */
export async function rateLimit(
    key: string,
    limit: number,
    windowMs: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
    const now = Date.now();
    try {
        const row = await getDb()
            .prepare(UPSERT)
            .bind(key, now, windowMs)
            .first<{ count: number; resetAt: number }>();
        if (row && row.count > limit) {
            return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((row.resetAt - now) / 1000)) };
        }
    } catch (err) {
        console.error('[rate-limit] D1 call failed, allowing request:', err);
    }
    return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Visitor IP. On Cloudflare, cf-connecting-ip is set by the edge and can't be
 * spoofed by the client; x-real-ip / the last x-forwarded-for hop are only
 * fallbacks for local dev.
 */
export function getClientIp(request: Request): string {
    const cfIp = request.headers.get('cf-connecting-ip')?.trim();
    if (cfIp) return cfIp;
    const realIp = request.headers.get('x-real-ip')?.trim();
    if (realIp) return realIp;
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
        const hops = forwarded.split(',').map((h) => h.trim()).filter(Boolean);
        if (hops.length) return hops[hops.length - 1];
    }
    return 'unknown';
}
