import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { requireSuperAdmin } from '@/lib/admin-auth';
import { recordAudit } from '@/lib/audit';
import { getClientIp } from '@/lib/rate-limit';
import { isRazorpayConfigured } from '@/lib/razorpay';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

const DEFAULTS: Record<string, string> = {
    platformName: 'Shakti Yoga',
    supportEmail: 'support@shaktiyoga.com',
    defaultTimezone: 'IST',
    teacher_rate_class: '500',
    teacher_rate_session: '800',
    // Growth flags — see src/lib/flags.ts (values are 'true' / 'false' / a number).
    flag_iapEnabled: 'true',
    flag_annualDefault: 'true',
    flag_showStarter: 'true',
    flag_showFamily: 'true',
    flag_trialPaywallDay: '6',
    social_instagram_url: '',
    social_youtube_url: '',
    social_facebook_url: '',
    social_whatsapp_url: 'https://wa.me/917760222478',
    social_whatsapp_channel_url: '',
};

export async function GET() {
    if (!(await requireSuperAdmin())) return forbidden();

    const allowed = Object.keys(DEFAULTS);
    const rows = await prisma.setting.findMany({ where: { key: { in: allowed } } });
    const settings = { ...DEFAULTS };
    for (const row of rows) settings[row.key] = row.value;

    const integrations = {
        razorpay: isRazorpayConfigured(),
        minio: true, // R2 binding, always present on Workers
    };

    return NextResponse.json({ settings, integrations });
}

export async function PUT(request: Request) {
    const admin = await requireSuperAdmin();
    if (!admin) return forbidden();

    try {
        const body = await request.json().catch(() => ({}));
        const allowed = Object.keys(DEFAULTS);
        const entries = Object.entries(body ?? {})
            .filter(([k, v]) => allowed.includes(k) && typeof v === 'string' && v.length <= 500)
            .map(([k, v]) => [k, (v as string).trim()] as const);

        await prisma.$transaction(
            entries.map(([key, value]) =>
                prisma.setting.upsert({
                    where: { key },
                    create: { key, value },
                    update: { value },
                }),
            ),
        );

        await recordAudit({
            actorId: admin.id, actorEmail: admin.email, ip: getClientIp(request),
            action: 'settings.update', entity: 'Setting',
            after: Object.fromEntries(entries),
        });

        // Social links are cached across requests for the footer; drop that now
        // so the admin's edit is live on the next render.
        if (entries.length) revalidateTag('settings', 'max');

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Admin settings PUT error:', error);
        return NextResponse.json({ error: 'Could not save settings' }, { status: 500 });
    }
}
