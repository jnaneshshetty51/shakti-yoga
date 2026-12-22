import { NextResponse } from 'next/server';
import { notifyFormSubmission } from '@/lib/form-notify';
import { prisma } from '@/lib/prisma';
import {
    hashPassword,
    issueSession,
    mapDatabaseRole,
    SESSION_MAX_AGE_REMEMBER,
} from '@/lib/auth';
import { rateLimit, getClientIp } from '@/lib/rate-limit';
import { readJson, str, optStr, email as parseEmail, handleValidationError, ValidationError } from '@/lib/validation';
import { signupPhoneError } from '@/lib/signup-phone';
import { recordEvent } from '@/lib/analytics';
import { redeemReferral } from '@/lib/referral';
import { linkLeadToUser } from '@/lib/leads';
import { sendEmail, emailLayout } from '@/lib/email';
import { SITE_URL } from '@/lib/site';
import { adminTier } from '@/lib/permissions';

const TIMEZONES = ['IST', 'PST', 'EST', 'CST', 'MST', 'GMT', 'CET', 'AEDT', 'AEST', 'NZDT'] as const;

/**
 * GET handler to provide endpoint information and avoid 405 Method Not Allowed
 * when accessed via browser or automated test crawlers.
 */
export async function GET() {
    return NextResponse.json({
        status: 'ok',
        endpoint: '/api/auth/mobile/register',
        method: 'POST',
        message: 'This endpoint accepts POST requests with user registration details.',
    });
}

/**
 * Native-app signup. Mirrors POST /api/auth/register but returns the session
 * JWT in the body instead of setting a cookie.
 */
export async function POST(request: Request) {
    try {
        const ip = getClientIp(request);
        const { allowed, retryAfterSeconds } = await rateLimit(`register:${ip}`, 5, 60 * 60 * 1000);
        if (!allowed) {
            return NextResponse.json(
                { error: 'Too many signup attempts. Please try again later.' },
                { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
            );
        }

        const body = await readJson(request);
        const email = parseEmail(body.email, 'Email');
        const password = str(body.password, { label: 'Password', min: 8, max: 200, trim: false });
        const firstName = str(body.firstName, { label: 'First name', min: 1, max: 100 });
        const lastName = str(body.lastName, { label: 'Last name', min: 1, max: 100 });
        const country = optStr(body.country, { label: 'Country', max: 100 });
        const phoneError = signupPhoneError(body.phone);
        if (phoneError) throw new ValidationError(phoneError);
        const phone = str(body.phone, { label: 'Mobile number' });
        const tzRaw = optStr(body.timezone, { label: 'Timezone', max: 60 });
        const tzKey = tzRaw?.trim().split(/[\s(]/)[0].toUpperCase();
        const timezone = (TIMEZONES as readonly string[]).includes(tzKey ?? '') ? tzKey! : 'IST';

        const existingUser = await prisma.user.findUnique({ where: { email } });
        if (existingUser) {
            return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 });
        }

        const passwordHash = await hashPassword(password);
        const fullName = `${firstName} ${lastName}`.replace(/\s+/g, ' ').trim();

        const user = await prisma.user.create({
            data: {
                email,
                passwordHash,
                name: fullName,
                country: country ?? null,
                timezone,
                phone,
                role: 'VISITOR',
            },
        });

        const mappedRole = mapDatabaseRole(user.role);
        const token = await issueSession(user, {
            maxAgeSeconds: SESSION_MAX_AGE_REMEMBER,
            platform: 'mobile',
            userAgent: request.headers.get('user-agent'),
        });

        const programInterest = optStr(body.programInterest, { label: 'Program interest', max: 50 });

        await linkLeadToUser(user.id, email, {
            programInterest: programInterest ?? 'EVERYDAY_YOGA',
            campaign: 'mobile_app',
        });

        const referralApplied = await redeemReferral(user.id, optStr(body.referralCode, { label: 'Referral code', max: 24 }))
            .catch(() => false);

        recordEvent('SIGNUP', { userId: user.id, metadata: { country: country ?? null, source: 'mobile', referred: referralApplied } });
        notifyFormSubmission({
            form: 'App signup',
            adminSubject: `New app signup: ${user.name}`,
            name: user.name,
            email: user.email,
            fields: [['Country', country ?? null], ['Phone', user.phone ?? null], ['Referred', referralApplied ? 'Yes' : null]],
            confirmation: false, // the welcome email below is their confirmation
        });
        sendEmail({
            to: user.email,
            subject: 'Welcome to Shakti Yoga',
            html: emailLayout(
                `<p>Namaste ${firstName},</p>
                 <p>Your account is ready. Start with a <a href="${SITE_URL}/trial" style="color:#4A6741;font-weight:bold">free trial class</a> — your first live Everyday Yoga session is on us, no card required.</p>
                 <p>Questions any time: just reply to this email.</p>`,
            ),
        }).catch(() => { });

        const { passwordHash: _p, tokenVersion: _tv, ...safeUser } = user;

        return NextResponse.json({
            token,
            expiresInSeconds: SESSION_MAX_AGE_REMEMBER,
            user: { ...safeUser, role: mappedRole, tier: adminTier(user.role) },
            referralApplied,
        }, { status: 201 });
    } catch (error) {
        try {
            return handleValidationError(error);
        } catch {
            console.error('Mobile registration error:', error);
            return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
        }
    }
}
