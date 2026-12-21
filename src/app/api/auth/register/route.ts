import { NextResponse } from 'next/server';
import { notifyFormSubmission } from '@/lib/form-notify';
import { randomBytes, createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { hashPassword, issueSession, mapDatabaseRole, setSessionCookie } from '@/lib/auth';
import { rateLimit, getClientIp } from '@/lib/rate-limit';
import { readJson, str, optStr, email as parseEmail, handleValidationError, ValidationError } from '@/lib/validation';
import { signupPhoneError } from '@/lib/signup-phone';
import { recordEvent } from '@/lib/analytics';
import { redeemReferral } from '@/lib/referral';
import { linkLeadToUser } from '@/lib/leads';
import { sendEmail, emailLayout } from '@/lib/email';
import { trialInviteEligible } from '@/lib/subscription';
import { SITE_URL } from '@/lib/site';

const VERIFY_TOKEN_TTL_MS = 48 * 60 * 60 * 1000; // 48h — longer than the password-reset window since there's no urgency pressure

const TIMEZONES = ['IST', 'PST', 'EST', 'CST', 'MST', 'GMT', 'CET', 'AEDT', 'AEST', 'NZDT'] as const;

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
        // tolerate labels like "IST (GMT+5:30)" from the signup form's <select>
        const tzKey = tzRaw?.trim().split(/[\s(]/)[0].toUpperCase();
        const timezone = (TIMEZONES as readonly string[]).includes(tzKey ?? '') ? tzKey! : 'IST';

        const existingUser = await prisma.user.findUnique({ where: { email } });
        if (existingUser) {
            return NextResponse.json(
                { error: 'An account with this email already exists' },
                { status: 409 }
            );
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
                role: 'VISITOR', // Default role for new signups
            },
        });

        const mappedRole = mapDatabaseRole(user.role);

        // Link any CRM lead for this email to the account it actually became —
        // signing up isn't a conversion (see lib/leads.ts markLeadConverted,
        // called on the first real paid membership instead).
        await linkLeadToUser(user.id, email);

        const token = await issueSession(user, { platform: 'web', userAgent: request.headers.get('user-agent') });

        await setSessionCookie(token);
        const referralApplied = await redeemReferral(user.id, optStr(body.referralCode, { label: 'Referral code', max: 24 }))
            .catch(() => false);
        recordEvent('SIGNUP', { userId: user.id, metadata: { country: country ?? null, referred: referralApplied } });

        // Signup itself never blocks on this — the account works immediately.
        // Verifying only unlocks referral-reward payout for whoever referred
        // this signup (see markReferralConverted in lib/referral.ts).
        const rawVerifyToken = randomBytes(32).toString('hex');
        await prisma.emailVerificationToken.create({
            data: {
                userId: user.id,
                tokenHash: createHash('sha256').update(rawVerifyToken).digest('hex'),
                expiresAt: new Date(Date.now() + VERIFY_TOKEN_TTL_MS),
            },
        }).catch(() => { });
        const verifyUrl = `${SITE_URL}/api/auth/verify-email?token=${rawVerifyToken}`;

        notifyFormSubmission({
            form: 'Website signup',
            adminSubject: `New website signup: ${user.name}`,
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
                 <p><a href="${verifyUrl}" style="color:#4A6741;font-weight:bold">Confirm your email address</a> to make sure you don't miss booking and billing notifications.</p>
                 <p>Questions any time: just reply to this email.</p>`,
            ),
        }).catch(() => { });

        const { passwordHash: _, tokenVersion: _tv, ...userWithoutPassword } = user;

        return NextResponse.json({
            user: {
                ...userWithoutPassword,
                role: mappedRole,
                // A brand-new account has no trial history and no live access.
                trialEligible: trialInviteEligible({ trialStartedAt: null, subscription: null }, mappedRole),
            },
            message: 'Account created successfully',
        }, { status: 201 });
    } catch (error) {
        try {
            return handleValidationError(error);
        } catch {
            console.error('Registration error:', error);
            return NextResponse.json(
                { error: 'Internal server error' },
                { status: 500 }
            );
        }
    }
}
