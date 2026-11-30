import { NextResponse } from 'next/server';
import { notifyFormSubmission } from '@/lib/form-notify';
import { prisma } from '@/lib/prisma';
import { SITE_URL } from '@/lib/site';
import { getSession } from '@/lib/auth';
import { submitIntake } from '@/lib/therapy-intake';

export const dynamic = 'force-dynamic';

/** POST /api/therapy/intake/submit — finalize the caller's assessment for therapist review. */
export async function POST() {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const result = await submitIntake(session.id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    const user = await prisma.user.findUnique({ where: { id: session.id }, select: { name: true, email: true } });
    if (user) {
        const i = result.intake;
        notifyFormSubmission({
            form: 'Yoga Therapy assessment',
            adminSubject: `Therapy assessment submitted: ${i.fullName || user.name}`,
            name: i.fullName || user.name,
            email: user.email,
            fields: [
                ['Primary concern', i.primaryConcern],
                ['Details', i.concernDescription],
                ['Age', i.age],
                ['Review it', `${SITE_URL}/admin/therapy`],
            ],
            confirmation: {
                subject: 'Your Yoga Therapy assessment is with our therapists',
                bodyHtml: '<p>Thank you for completing your health assessment. One of our yoga therapists will review it and get back to you within two working days with a recommendation and next steps.</p>',
            },
        });
    }
    return NextResponse.json({ intake: result.intake });
}
