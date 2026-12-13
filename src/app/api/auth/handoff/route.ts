import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { issueSession, SESSION_MAX_AGE } from '@/lib/auth';

/**
 * GET /api/auth/handoff?token=…&next=/path — exchanges a one-time token minted
 * by POST /api/auth/web-handoff (for a bearer-token mobile session) for a real
 * cookie session, then redirects to `next`.
 *
 * This used to run inside the middleware, which meant the edge bundle carried
 * Prisma, the D1 adapter and the 3.2MB query-compiler WASM into every single
 * page request. The middleware now just redirects here, so that weight is only
 * loaded by the handful of app→web handoffs that actually need it.
 */
function safeNext(raw: string | null): string {
    if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes(':') || raw.includes('\\')) {
        return '/dashboard/billing';
    }
    return raw;
}

export async function GET(request: Request) {
    const url = new URL(request.url);
    const rawToken = url.searchParams.get('token');
    const next = safeNext(url.searchParams.get('next'));

    if (!rawToken) return NextResponse.redirect(new URL(next, url.origin), 303);

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken));
    const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');

    const row = await prisma.webHandoffToken.findUnique({ where: { tokenHash } });
    if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
        // Invalid/expired/already-used — carry on as a plain anonymous request
        // rather than surfacing a dead token.
        return NextResponse.redirect(new URL(next, url.origin), 303);
    }

    // Single conditional write: two browser tabs (or a retry) racing on the same
    // token can only produce one session.
    const claim = await prisma.webHandoffToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
    });
    if (claim.count === 0) return NextResponse.redirect(new URL(next, url.origin), 303);

    const user = await prisma.user.findUnique({ where: { id: row.userId } });
    if (!user) return NextResponse.redirect(new URL(next, url.origin), 303);

    const jwt = await issueSession(user, {
        maxAgeSeconds: SESSION_MAX_AGE,
        platform: 'web',
        userAgent: request.headers.get('user-agent'),
    });

    const response = NextResponse.redirect(new URL(next, url.origin), 303);
    response.cookies.set('token', jwt, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: SESSION_MAX_AGE,
        path: '/',
    });
    return response;
}
