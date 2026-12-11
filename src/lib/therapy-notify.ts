import { prisma } from '@/lib/prisma';
import { sendPush } from '@/lib/push';
import { pushTemplates } from '@/lib/push-templates';
import { sendEmail, emailLayout } from '@/lib/email';
import { formatSessionDateTime, zoneLabel } from '@/lib/timezone';
/**
 * Member notifications for the 1:1 Yoga Therapy allocation flow. Every event
 * is a push (when the member has devices) plus a short email; neither failure
 * ever blocks the underlying admin action.
 */

async function notifyMember(userId: string, push: ReturnType<typeof pushTemplates.therapistAssigned>, subject: string, bodyHtml: string): Promise<void> {
    try {
        await sendPush(userId, push);
    } catch (error) {
        console.error('[therapy-notify] push failed', push.title, error);
    }
    try {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
        if (!user) return;
        await sendEmail({
            to: user.email,
            subject,
            html: emailLayout(bodyHtml),
        });
    } catch (error) {
        console.error('[therapy-notify] email failed', subject, error);
    }
}

export function notifyTherapistAssigned(userId: string, therapistName: string): Promise<void> {
    return notifyMember(
        userId,
        pushTemplates.therapistAssigned(therapistName),
        'Your Yoga Therapy therapist is assigned',
        `<p>Good news — <strong>${therapistName}</strong> has been assigned as your 1:1 Yoga Therapy therapist. Your session schedule will follow shortly.</p>`,
    );
}

export function notifyScheduleAllocated(userId: string, firstSession: Date, timezone: string | null | undefined): Promise<void> {
    const when = formatSessionDateTime(firstSession, timezone);
    return notifyMember(
        userId,
        pushTemplates.scheduleAllocated(when, zoneLabel(timezone)),
        'Your Yoga Therapy schedule is ready',
        `<p>Your 1:1 Yoga Therapy schedule has been set. Your first session is <strong>${when}</strong> — see your dashboard for the full schedule.</p>`,
    );
}

export function notifySessionRescheduled(userId: string, newDate: Date, timezone: string | null | undefined): Promise<void> {
    const when = formatSessionDateTime(newDate, timezone);
    return notifyMember(
        userId,
        pushTemplates.sessionRescheduled(when, zoneLabel(timezone)),
        'Your Yoga Therapy session was rescheduled',
        `<p>Your 1:1 session has been moved to <strong>${when}</strong> (${zoneLabel(timezone)}).</p>`,
    );
}

export function notifySessionCancelled(userId: string, oldDate: Date, timezone: string | null | undefined): Promise<void> {
    const when = formatSessionDateTime(oldDate, timezone);
    return notifyMember(
        userId,
        pushTemplates.sessionCancelled(when),
        'Your Yoga Therapy session was cancelled',
        `<p>The 1:1 session scheduled for <strong>${when}</strong> has been cancelled by the Shakti team. Your schedule will be updated shortly.</p>`,
    );
}

export function notifyPlanPaused(userId: string): Promise<void> {
    return notifyMember(
        userId,
        pushTemplates.planPaused(),
        'Your Yoga Therapy plan is paused',
        `<p>Your 1:1 Yoga Therapy plan has been paused. Upcoming sessions are on hold until the Shakti team resumes your plan.</p>`,
    );
}

export function notifyPlanResumed(userId: string, nextSession: Date | null, timezone: string | null | undefined): Promise<void> {
    const extra = nextSession ? ` Your next session is <strong>${formatSessionDateTime(nextSession, timezone)}</strong>.` : '';
    return notifyMember(
        userId,
        pushTemplates.planResumed(),
        'Your Yoga Therapy plan resumed',
        `<p>Your 1:1 Yoga Therapy plan is active again.${extra}</p>`,
    );
}

export function notifyPlanCompleted(userId: string): Promise<void> {
    return notifyMember(
        userId,
        pushTemplates.planCompleted(),
        'You completed your Yoga Therapy plan',
        `<p>You have completed your 1:1 Yoga Therapy plan. Congratulations on the work you put in.</p>`,
    );
}
