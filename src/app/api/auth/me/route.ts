import { NextResponse } from 'next/server';
import {
    readSessionToken,
    verifyToken,
    issueSession,
    mapDatabaseRole,
    isSessionValid,
    setSessionCookie,
    clearSessionCookie,
    SESSION_MAX_AGE_REMEMBER,
} from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { syncSubscriptionState, trialInviteEligible } from '@/lib/subscription';
import { adminTier } from '@/lib/permissions';

export async function GET() {
    try {
        const token = await readSessionToken();

        if (!token) {
            return NextResponse.json({ user: null });
        }

        const payload = await verifyToken(token);

        if (!payload) {
            await clearSessionCookie();
            return NextResponse.json({ user: null });
        }

        const user = await prisma.user.findUnique({
            where: { id: payload.id },
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
                active: true,
                phone: true,
                country: true,
                timezone: true,
                avatarUrl: true,
                credits: true,
                tokenVersion: true,
                adminDepartment: true,
                trialStartedAt: true,
                subscription: { select: { status: true, renewalDate: true } },
            },
        });

        if (!user || !user.active) {
            // Token references a user that no longer exists — drop the stale cookie
            // so the browser stops sending it (otherwise middleware keeps letting
            // them past to pages that then bounce them here).
            await clearSessionCookie();
            return NextResponse.json({ user: null });
        }

        // Session revoked (password reset / log-out-everywhere / this one
        // device logged out) — reject and clear.
        if (!(await isSessionValid(payload, user))) {
            await clearSessionCookie();
            return NextResponse.json({ user: null });
        }

        const effectiveRole = await syncSubscriptionState(user.id, user.role);
        const mappedRole = mapDatabaseRole(effectiveRole);
        const { tokenVersion: _tv, active: _active, adminDepartment, trialStartedAt, subscription, ...safeUser } = user;

        // Keep the session claims in sync with reality so middleware and the
        // client agree (e.g. after a lazy subscription expiry or a name change).
        // Also proactively re-mint when the token is close to expiry, so an
        // actively-used native session never hard-logs-out at the 30-day mark.
        const secondsLeft = typeof payload.exp === 'number'
            ? payload.exp - Math.floor(Date.now() / 1000)
            : null;
        const claimsDrifted =
            mappedRole !== payload.role || user.name !== payload.name || user.email !== payload.email
            || (payload.dept ?? null) !== (adminDepartment ?? null);
        const nearExpiry = secondsLeft !== null && secondsLeft < 7 * 24 * 60 * 60;

        let freshToken: string | undefined;
        if (claimsDrifted || nearExpiry) {
            // On near-expiry, roll the session forward a full window. On a plain
            // drift, preserve whatever lifetime is left.
            const ttl = nearExpiry || secondsLeft === null
                ? SESSION_MAX_AGE_REMEMBER
                : Math.max(60, secondsLeft);
            freshToken = await issueSession(
                { ...user, role: effectiveRole },
                { maxAgeSeconds: ttl, replacesJti: typeof payload.jti === 'string' ? payload.jti : null },
            );
            await setSessionCookie(freshToken, ttl);
        }

        // Drives the in-app trial invitation only. It is never a gate: buying a
        // membership has no trial prerequisite anywhere in the API.
        const trialEligible = trialInviteEligible({ trialStartedAt, subscription }, mappedRole);

        return NextResponse.json({
            user: { ...safeUser, role: mappedRole, tier: adminTier(effectiveRole), department: adminDepartment, trialEligible },
            // The native app has no cookie jar — when we re-mint the session it
            // must pick up the new token from the body and persist it.
            ...(freshToken ? { token: freshToken } : {}),
        });
    } catch (error) {
        console.error('Me API error:', error);
        return NextResponse.json({ error: 'Unable to verify your session. Please try again.' }, { status: 503 });
    }
}
