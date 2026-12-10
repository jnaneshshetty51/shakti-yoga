import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/jwt';
import { issueSession, SESSION_MAX_AGE } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const REGION_COOKIE = 'sy_region';
const REGION_MAX_AGE = 60 * 60 * 24 * 180; // 180 days

const CAMPAIGN_COOKIE = 'sy_campaign';
const CAMPAIGN_MAX_AGE = 60 * 60 * 24 * 90; // 90 days — first-touch attribution window

/** country ISO code → pricing region. Anything that isn't India is INTL. */
function regionFromCountry(country: string | null | undefined): 'IN' | 'INTL' {
    const c = (country || '').trim().toUpperCase();
    if (!c || c === 'IN' || c === 'IND' || c === 'INDIA' || c === 'INR') return 'IN';
    return 'INTL';
}

export async function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;
    const isApi = pathname.startsWith('/api/');
    const needsAdmin = pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin');
    const needsTeacher = pathname === '/teacher' || pathname.startsWith('/teacher/') || pathname.startsWith('/api/teacher');
    const needsMember = pathname.startsWith('/dashboard');
    const needsAuth = needsAdmin || needsTeacher || needsMember;

    // ---- Mobile → web session handoff (?handoff=) -------------------------
    // Exchanges a one-time token (minted by /api/auth/web-handoff for a
    // bearer-token mobile session) for a real cookie session, then redirects
    // to the same path with the token stripped. Lets "Change plan" open the
    // web checkout from the app without forcing a second login.
    const handoffToken = request.nextUrl.searchParams.get('handoff');
    if (handoffToken) {
        const clean = new URL(pathname + request.nextUrl.search, request.url);
        clean.searchParams.delete('handoff');

        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(handoffToken));
        const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
        const row = await prisma.webHandoffToken.findUnique({ where: { tokenHash } });
        if (row && !row.usedAt && row.expiresAt.getTime() > Date.now()) {
            const user = await prisma.user.findUnique({ where: { id: row.userId } });
            if (user) {
                await prisma.webHandoffToken.update({ where: { id: row.id }, data: { usedAt: new Date() } });
                const jwt = await issueSession(user, { maxAgeSeconds: SESSION_MAX_AGE, platform: 'web', userAgent: request.headers.get('user-agent') });
                const res = NextResponse.redirect(clean);
                res.cookies.set('token', jwt, {
                    httpOnly: true,
                    secure: process.env.NODE_ENV === 'production',
                    sameSite: 'lax',
                    maxAge: SESSION_MAX_AGE,
                    path: '/',
                });
                return res;
            }
        }
        // Invalid/expired/already-used — fall through as a plain anonymous
        // request to the clean URL rather than surfacing a dead token.
        return NextResponse.redirect(clean);
    }

    // ---- Pricing region (every route) -------------------------------------
    // Precedence: ?region= override → existing cookie → GeoIP header → IN.
    const override = request.nextUrl.searchParams.get('region');
    let region = request.cookies.get(REGION_COOKIE)?.value;
    if (override === 'IN' || override === 'INTL') {
        region = override;
    } else if (override) {
        region = regionFromCountry(override);
    }
    if (region !== 'IN' && region !== 'INTL') {
        // Cloudflare sets cf-ipcountry on every request.
        const country = request.headers.get('cf-ipcountry');
        region = regionFromCountry(country);
    }

    // ---- Marketing attribution (first-touch, every route) -----------------
    // Whichever campaign/source tag the visitor first arrived under sticks for
    // 90 days, so a lead created days later on /contact (or a signup) still
    // carries where they actually came from. Never overwrites once captured.
    let campaign = request.cookies.get(CAMPAIGN_COOKIE)?.value ?? null;
    if (!campaign) {
        const params = request.nextUrl.searchParams;
        const utmSource = params.get('utm_source');
        const utmMedium = params.get('utm_medium');
        const utmCampaign = params.get('utm_campaign');
        if (utmSource || utmCampaign) {
            campaign = [utmSource, utmMedium, utmCampaign].filter(Boolean).join('/').slice(0, 200);
        }
    }

    // Make the resolved region/campaign visible to server components on THIS
    // request (the cookie only takes effect on the next one).
    const forwarded = new Headers(request.headers);
    forwarded.set('x-sy-region', region);
    if (campaign) forwarded.set('x-sy-campaign', campaign);

    const finish = (res: NextResponse) => {
        if (request.cookies.get(REGION_COOKIE)?.value !== region) res.cookies.set(REGION_COOKIE, region!, {
            maxAge: REGION_MAX_AGE,
            path: '/',
            sameSite: 'lax',
        });
        if (campaign && !request.cookies.has(CAMPAIGN_COOKIE)) {
            res.cookies.set(CAMPAIGN_COOKIE, campaign, {
                maxAge: CAMPAIGN_MAX_AGE,
                path: '/',
                sameSite: 'lax',
            });
        }
        return res;
    };

    // ---- Auth gate (protected routes only) -------------------------------
    if (!needsAuth) {
        if (isApi) return NextResponse.next();
        return finish(NextResponse.next({ request: { headers: forwarded } }));
    }

    const authHeader = request.headers.get('authorization');
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearer || request.cookies.get('token')?.value;
    const payload = token ? await verifyToken(token) : null;

    if (!payload) {
        if (isApi) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const loginUrl = new URL('/login', request.url);
        loginUrl.searchParams.set('from', pathname + request.nextUrl.search);
        return finish(NextResponse.redirect(loginUrl));
    }

    const role = payload.role;
    const home = role === 'admin' ? '/admin' : role === 'teacher' ? '/teacher' : '/dashboard';

    if (needsAdmin && role !== 'admin') {
        if (isApi) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        return finish(NextResponse.redirect(new URL(home, request.url)));
    }
    if (needsTeacher && role !== 'teacher' && role !== 'admin') {
        if (isApi) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        return finish(NextResponse.redirect(new URL(home, request.url)));
    }
    if (needsMember && role === 'teacher') {
        return finish(NextResponse.redirect(new URL('/teacher', request.url)));
    }

    if (isApi) return NextResponse.next();
    return finish(NextResponse.next({ request: { headers: forwarded } }));
}

export const config = {
    // Everything except API routes, Next internals, and static files.
    // Excluding /api preserves native HTTP streaming and prevents the Edge
    // proxy from disturbing/locking multipart/form-data upload streams.
    // All API routes enforce their own requireAdmin/requireTeacher/getSession guards.
    matcher: ['/((?!api|_next/static|_next/image|favicon.ico|\\.well-known|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|txt|xml|woff2?)$).*)'],
};
