import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { hashPassword, issueSession, mapDatabaseRole, setSessionCookie } from '@/lib/auth';
import { rateLimit, getClientIp } from '@/lib/rate-limit';
import { readJson, str, email as parseEmail, handleValidationError } from '@/lib/validation';
import { Role } from '@/generated/prisma/client';

export const dynamic = 'force-dynamic';

const digest = (s: string) => createHash('sha256').update(s).digest();

/** GET /api/setup — reports whether initial first-admin bootstrap is still open. */
export async function GET() {
    try {
        const adminCount = await prisma.user.count({ where: { role: Role.SUPER_ADMIN } });
        if (adminCount > 0) {
            return NextResponse.json({ setupRequired: false });
        }
        return NextResponse.json({
            setupRequired: true,
            configured: Boolean(process.env.SETUP_TOKEN),
        });
    } catch (error) {
        console.error('Setup status error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/**
 * POST /api/setup — one-time creation of the first SUPER_ADMIN on a fresh
 * install. Locks permanently as soon as any SUPER_ADMIN exists and requires
 * the server-side SETUP_TOKEN secret.
 */
export async function POST(request: Request) {
    try {
        const ip = getClientIp(request);
        const { allowed, retryAfterSeconds } = await rateLimit(`setup:${ip}`, 10, 15 * 60 * 1000);
        if (!allowed) {
            return NextResponse.json(
                { error: 'Too many setup attempts. Please try again later.' },
                { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
            );
        }

        const existingAdmins = await prisma.user.count({ where: { role: Role.SUPER_ADMIN } });
        if (existingAdmins > 0) {
            return NextResponse.json(
                { error: 'Initial admin setup has already been completed.' },
                { status: 403 },
            );
        }

        const expectedToken = process.env.SETUP_TOKEN;
        if (!expectedToken) {
            return NextResponse.json(
                { error: 'SETUP_TOKEN is not configured on this deployment.' },
                { status: 503 },
            );
        }

        const body = await readJson(request);
        const setupToken = str(body.setupToken, { label: 'Setup token', min: 1, max: 500, trim: false });
        if (!timingSafeEqual(digest(setupToken), digest(expectedToken))) {
            return NextResponse.json({ error: 'Invalid setup token.' }, { status: 403 });
        }

        const name = str(body.name, { label: 'Full name', min: 1, max: 120 });
        const email = parseEmail(body.email, 'Email');
        const password = str(body.password, { label: 'Password', min: 10, max: 200, trim: false });

        const existingUser = await prisma.user.findUnique({ where: { email } });
        if (existingUser) {
            return NextResponse.json(
                { error: 'An account with this email already exists.' },
                { status: 409 },
            );
        }

        const passwordHash = await hashPassword(password);
        const user = await prisma.user.create({
            data: {
                name,
                email,
                passwordHash,
                role: Role.SUPER_ADMIN,
                emailVerified: true,
                active: true,
                timezone: 'IST',
            },
        });

        // D1 has no multi-statement ACID transactions: verify we didn't race
        // with another concurrent setup request.
        const totalAdmins = await prisma.user.count({ where: { role: Role.SUPER_ADMIN } });
        if (totalAdmins > 1) {
            const firstAdmin = await prisma.user.findFirst({
                where: { role: Role.SUPER_ADMIN },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                select: { id: true },
            });
            if (firstAdmin && firstAdmin.id !== user.id) {
                await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
                return NextResponse.json(
                    { error: 'Initial admin setup has already been completed.' },
                    { status: 403 },
                );
            }
        }

        await prisma.auditLog.create({
            data: {
                actorId: user.id,
                actorEmail: user.email,
                action: 'system.setup.super_admin',
                entity: 'User',
                entityId: user.id,
                ip,
            },
        }).catch(() => {});

        const token = await issueSession(user, {
            platform: 'web',
            userAgent: request.headers.get('user-agent'),
        });
        await setSessionCookie(token);

        return NextResponse.json(
            {
                ok: true,
                user: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    role: mapDatabaseRole(user.role),
                },
            },
            { status: 201 },
        );
    } catch (error) {
        try {
            return handleValidationError(error);
        } catch {
            console.error('Admin setup error:', error);
            return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
        }
    }
}
