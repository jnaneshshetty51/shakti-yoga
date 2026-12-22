import type { PushMessage } from '@/lib/push';

/**
 * Fixed-copy transactional push notifications — the actual message text is
 * the same every time they fire, unlike admin broadcasts (author-supplied)
 * or content-publish notices (built from the published item). Named here,
 * next to each other, so a copy change doesn't require finding every call
 * site by grep, and so two call sites can't quietly drift apart on wording.
 */
export const pushTemplates = {
    membershipRenewed: (planName: string): PushMessage => ({
        title: 'Membership renewed',
        body: `Your ${planName} plan renewed successfully.`,
        url: '/dashboard/billing',
        channelId: 'billing',
    }),
    paymentFailed: (): PushMessage => ({
        title: 'A payment did not go through',
        body: 'Update your payment method to keep your Shakti Yoga access.',
        url: '/dashboard/billing',
        channelId: 'billing',
    }),
    sessionLinkReady: (): PushMessage => ({
        title: 'Your session link is ready',
        body: 'Tap to open your 1:1 session details.',
        url: '/dashboard/therapy/schedule',
        channelId: 'sessions',
    }),
    classStartingSoon: (className: string, minutes: number, teacherName?: string): PushMessage => ({
        title: `${className} starts in ${minutes} min`,
        body: teacherName ? `With ${teacherName} — see you on the mat!` : 'See you on the mat!',
        url: '/dashboard/classes',
        channelId: 'classes',
    }),
    classRescheduled: (className: string, when: string): PushMessage => ({
        title: 'Class time changed',
        body: `${className} is now ${when} IST.`,
        url: '/dashboard/classes',
        channelId: 'classes',
    }),
    classTeacherChanged: (className: string, when: string, teacherName: string): PushMessage => ({
        title: 'New teacher for your class',
        body: `${className} on ${when} IST will now be led by ${teacherName}.`,
        url: '/dashboard/classes',
        channelId: 'classes',
    }),
    sessionStartingSoon: (minutes: number, teacherName?: string): PushMessage => ({
        title: `Your 1:1 session starts in ${minutes} min`,
        body: teacherName ? `With ${teacherName}` : 'Tap to open your session details.',
        url: '/dashboard/therapy/schedule',
        channelId: 'sessions',
    }),
    // — 1:1 Yoga Therapy allocation flow (the Shakti team assigns therapist +
    // schedule; the member never books a slot themselves) —
    therapistAssigned: (therapistName: string): PushMessage => ({
        title: 'Your therapist is assigned',
        body: `${therapistName} will be guiding your 1:1 Yoga Therapy sessions.`,
        url: '/dashboard/therapy/schedule',
        channelId: 'sessions',
    }),
    scheduleAllocated: (firstSession: string, timezone: string): PushMessage => ({
        title: 'Your therapy schedule is ready',
        body: `First session: ${firstSession} (${timezone}).`,
        url: '/dashboard/therapy/schedule',
        channelId: 'sessions',
    }),
    sessionRescheduled: (when: string, timezone: string): PushMessage => ({
        title: 'Your session was rescheduled',
        body: `Your 1:1 session moved to ${when} (${timezone}).`,
        url: '/dashboard/therapy/schedule',
        channelId: 'sessions',
    }),
    sessionCancelled: (when: string): PushMessage => ({
        title: 'Your session was cancelled',
        body: `The 1:1 session on ${when} was cancelled by the Shakti team.`,
        url: '/dashboard/therapy/schedule',
        channelId: 'sessions',
    }),
    planPaused: (): PushMessage => ({
        title: 'Your therapy plan is paused',
        body: 'Upcoming sessions are on hold. We\'ll notify you when they resume.',
        url: '/dashboard/therapy/schedule',
        channelId: 'sessions',
    }),
    planResumed: (): PushMessage => ({
        title: 'Your therapy plan resumed',
        body: 'Your upcoming 1:1 sessions are scheduled again — check your schedule.',
        url: '/dashboard/therapy/schedule',
        channelId: 'sessions',
    }),
    planCompleted: (): PushMessage => ({
        title: 'Therapy plan completed',
        body: 'You\'ve completed your 1:1 Yoga Therapy plan. Well done!',
        url: '/dashboard',
        channelId: 'sessions',
    }),
};
