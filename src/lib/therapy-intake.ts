import { prisma } from '@/lib/prisma';
import { ValidationError } from '@/lib/validation';
import { TherapyIntakeStatus, type TherapyIntake } from '@/generated/prisma/client';
import { sendEmail, emailLayout } from '@/lib/email';
import { sendPush } from '@/lib/push';
import { escapeHtml } from '@/lib/form-notify';
import { SITE_URL } from '@/lib/site';

/** Fields the applicant can fill in, one sitting, saved as they go. */
export interface IntakeDraftFields {
    fullName?: string;
    age?: number;
    gender?: string;
    heightCm?: number;
    weightKg?: number;
    primaryConcern?: string;
    concernDuration?: string;
    concernDescription?: string;
    injuriesSurgeries?: string;
    medicalConditions?: string;
    medications?: string;
    familyHistory?: string;
    priorYogaTherapy?: string;
    consentGiven?: boolean;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
}

// Once a therapist has opened it for review, the applicant can no longer edit.
const EDITABLE_STATUSES: TherapyIntakeStatus[] = [TherapyIntakeStatus.DRAFT, TherapyIntakeStatus.SUBMITTED];

export function isEditable(status: TherapyIntakeStatus): boolean {
    return EDITABLE_STATUSES.includes(status);
}

function num(value: unknown, label: string): number | undefined {
    if (value === undefined || value === null || value === '') return undefined;
    const n = Number(value);
    if (!Number.isFinite(n)) throw new ValidationError(`${label} must be a number.`);
    return n;
}

function txt(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') throw new ValidationError('Expected a string field.');
    return value.trim() || undefined;
}

/**
 * Parse a raw request body into draft fields, dropping unset keys so a
 * partial save never clobbers previously-saved data. Shared by the
 * applicant's own save route and the admin (THERAPIST) on-behalf-of route.
 */
export function parseIntakeFields(body: Record<string, unknown>): IntakeDraftFields {
    const fields: IntakeDraftFields = {
        fullName: txt(body.fullName),
        age: num(body.age, 'Age'),
        gender: txt(body.gender),
        heightCm: num(body.heightCm, 'Height'),
        weightKg: num(body.weightKg, 'Weight'),
        primaryConcern: txt(body.primaryConcern),
        concernDuration: txt(body.concernDuration),
        concernDescription: txt(body.concernDescription),
        injuriesSurgeries: txt(body.injuriesSurgeries),
        medicalConditions: txt(body.medicalConditions),
        medications: txt(body.medications),
        familyHistory: txt(body.familyHistory),
        priorYogaTherapy: txt(body.priorYogaTherapy),
        emergencyContactName: txt(body.emergencyContactName),
        emergencyContactPhone: txt(body.emergencyContactPhone),
    };
    if (typeof body.consentGiven === 'boolean') fields.consentGiven = body.consentGiven;

    (Object.keys(fields) as (keyof IntakeDraftFields)[]).forEach((k) => {
        if (fields[k] === undefined) delete fields[k];
    });
    return fields;
}

export async function getIntake(userId: string): Promise<TherapyIntake | null> {
    return prisma.therapyIntake.findUnique({ where: { userId } });
}

export type SaveResult =
    | { ok: true; intake: TherapyIntake }
    | { ok: false; error: string; status: number };

/** Create-or-update the caller's draft. Refuses once a therapist has started reviewing it. */
export async function saveIntakeDraft(userId: string, fields: IntakeDraftFields): Promise<SaveResult> {
    const existing = await prisma.therapyIntake.findUnique({ where: { userId }, select: { id: true } });
    if (!existing) {
        try {
            const intake = await prisma.therapyIntake.create({ data: { userId, ...fields } });
            return { ok: true, intake };
        } catch (error) {
            if ((error as { code?: string }).code !== 'P2002') throw error;
        }
    }
    const updated = await prisma.therapyIntake.updateMany({ where: { userId, status: { in: EDITABLE_STATUSES } }, data: fields });
    if (!updated.count) return { ok: false, error: 'Your assessment is already under review and can no longer be edited.', status: 409 };
    const intake = await prisma.therapyIntake.findUniqueOrThrow({ where: { userId } });
    return { ok: true, intake };
}

const REQUIRED_FOR_SUBMIT: (keyof IntakeDraftFields)[] = [
    'fullName', 'age', 'gender', 'primaryConcern', 'concernDescription', 'emergencyContactName', 'emergencyContactPhone',
];

export async function submitIntake(userId: string): Promise<SaveResult> {
    const existing = await prisma.therapyIntake.findUnique({ where: { userId } });
    if (!existing) return { ok: false, error: 'Start your assessment before submitting.', status: 404 };
    if (!isEditable(existing.status)) {
        return { ok: false, error: 'Your assessment is already under review.', status: 409 };
    }
    const missing = REQUIRED_FOR_SUBMIT.filter((k) => existing[k] === null || existing[k] === undefined || existing[k] === '');
    if (missing.length > 0) {
        return { ok: false, error: `Please complete: ${missing.join(', ')}.`, status: 400 };
    }
    if (!existing.consentGiven) {
        return { ok: false, error: 'Please give consent to continue.', status: 400 };
    }
    const updated = await prisma.therapyIntake.updateMany({
        where: { userId, status: { in: EDITABLE_STATUSES }, updatedAt: existing.updatedAt },
        data: { status: TherapyIntakeStatus.SUBMITTED, submittedAt: new Date() },
    });
    if (!updated.count) return { ok: false, error: 'Your assessment changed. Reload before submitting.', status: 409 };
    const intake = await prisma.therapyIntake.findUniqueOrThrow({ where: { userId } });
    return { ok: true, intake };
}

export type Decision = 'RECOMMENDED' | 'RECOMMENDED_WITH_CONDITIONS' | 'NOT_RECOMMENDED';

/** Admin marks an intake as opened for review — locks it from further applicant edits. */
export async function beginReview(intakeId: string): Promise<TherapyIntake> {
    await prisma.therapyIntake.updateMany({
        where: { id: intakeId, status: TherapyIntakeStatus.SUBMITTED },
        data: { status: TherapyIntakeStatus.UNDER_REVIEW },
    });
    return prisma.therapyIntake.findUniqueOrThrow({ where: { id: intakeId } });
}

export async function decideIntake(
    intakeId: string,
    adminId: string,
    decision: Decision,
    notes: string | undefined,
): Promise<TherapyIntake> {
    const intake = await prisma.therapyIntake.update({
        where: { id: intakeId },
        data: {
            status: decision,
            reviewedAt: new Date(),
            reviewedById: adminId,
            reviewNotes: notes ?? null,
        },
        include: { user: { select: { id: true, name: true, email: true } } },
    });

    if (decision === 'RECOMMENDED' || decision === 'RECOMMENDED_WITH_CONDITIONS') {
        const firstName = intake.user.name?.split(' ')[0] || 'there';
        await Promise.all([sendEmail({
            to: intake.user.email,
            subject: 'Your Yoga Therapy assessment recommendation is ready',
            html: emailLayout(
                `<p>Namaste ${escapeHtml(firstName)},</p>
                 <p>A Shakti Yoga Therapist has reviewed your assessment and you are <strong>recommended for Yoga Therapy</strong>.${decision === 'RECOMMENDED_WITH_CONDITIONS' ? ' Our team noted a few conditions to consider as we tailor your program.' : ''}</p>
                 ${notes ? `<p style="background:#F7F5F0;padding:12px;border-radius:8px;border-left:3px solid #4A6741;"><strong>Therapist Notes:</strong> ${escapeHtml(notes)}</p>` : ''}
                 <p>View your recommendation and the next steps for your therapy plan:</p>
                 <p><a href="${SITE_URL}/yoga-therapy/intake" style="background:#4A6741;color:#fff;padding:10px 20px;border-radius:24px;text-decoration:none;display:inline-block;font-weight:bold;">View your assessment</a></p>`,
            ),
        }).catch(error => console.error('[therapy] Recommendation email failed', error)),
        sendPush(intake.userId, {
            title: 'Assessment Reviewed',
            body: 'Your Yoga Therapy assessment is recommended! Tap to view your recommendation.',
            url: '/therapy-intake',
            channelId: 'sessions',
        }).catch(error => console.error('[therapy] Recommendation push failed', error))]);
    }

    return intake;
}

/**
 * What the applicant is shown — collapses NOT_RECOMMENDED into the same neutral
 * "still reviewing" message as UNDER_REVIEW. Per plan: a non-recommendation is
 * communicated by the team directly, never surfaced as a status in the product.
 */
export function applicantFacingStatus(status: TherapyIntakeStatus): TherapyIntakeStatus {
    return status === TherapyIntakeStatus.NOT_RECOMMENDED ? TherapyIntakeStatus.UNDER_REVIEW : status;
}
