import { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { sendPush } from '@/lib/push';
import { sendEmail, emailLayout } from '@/lib/email';
import { formatPrice, getPlan } from '@/lib/pricing';
import { SITE_URL } from '@/lib/site';

/**
 * Membership fee reminders — push to the app + email, once per member, billing
 * period and stage (FeeReminder is the idempotency ledger, so the daily cron
 * can safely run more often or be re-run).
 *
 * Who: the PAYER of a website (Razorpay) membership — not family seats (the
 * owner pays), not trials, not App Store / Play Store subscriptions (the
 * stores send their own renewal notices and charge automatically).
 *
 *  - Auto-renewing (Razorpay subscription): one heads-up 3 days before the charge.
 *  - Pay-each-period (one-time orders): 3 days before, on the due day, and
 *    3 days after if still unpaid (renewalDate only moves forward on payment).
 */

const DAY = 86_400_000;

type Stage = 'renews_3d' | 'due_3d' | 'due_today' | 'overdue_3d';

function fmtDate(d: Date): string {
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function stageFor(renewal: Date, recurring: boolean, now: Date): Stage | null {
    const diff = renewal.getTime() - now.getTime();
    if (recurring) return diff > 0 && diff <= 3 * DAY ? 'renews_3d' : null;
    if (diff > DAY && diff <= 3 * DAY) return 'due_3d';
    if (diff > -DAY && diff <= DAY) return 'due_today';
    if (diff <= -3 * DAY && diff > -6 * DAY) return 'overdue_3d';
    return null;
}

function copy(stage: Stage, planName: string, amount: string, due: string) {
    switch (stage) {
        case 'renews_3d':
            return {
                title: 'Membership renews soon',
                body: `Your ${planName} plan renews on ${due} (${amount}). No action needed.`,
                html: `<p>A quick heads-up: your <strong>${planName}</strong> membership renews automatically on <strong>${due}</strong> for <strong>${amount}</strong>.</p>
                       <p>Nothing to do — your classes continue uninterrupted. To change or pause your plan, visit <a href="${SITE_URL}/dashboard/billing">Plan &amp; Billing</a>.</p>`,
            };
        case 'due_3d':
            return {
                title: 'Membership fee due in 3 days',
                body: `Your ${planName} fee of ${amount} is due on ${due}. Renew to keep your classes.`,
                html: `<p>Your <strong>${planName}</strong> membership fee of <strong>${amount}</strong> is due on <strong>${due}</strong>.</p>
                       <p><a href="${SITE_URL}/dashboard/billing" style="display:inline-block;padding:10px 18px;background:#4A6741;color:#fff;border-radius:6px;text-decoration:none">Renew my membership</a></p>`,
            };
        case 'due_today':
            return {
                title: 'Membership fee due today',
                body: `Your ${planName} fee of ${amount} is due today. Renew now to keep joining classes.`,
                html: `<p>Your <strong>${planName}</strong> membership fee of <strong>${amount}</strong> is due today (${due}).</p>
                       <p><a href="${SITE_URL}/dashboard/billing" style="display:inline-block;padding:10px 18px;background:#4A6741;color:#fff;border-radius:6px;text-decoration:none">Renew now</a></p>`,
            };
        case 'overdue_3d':
            return {
                title: 'Your membership has lapsed',
                body: `Your ${planName} fee (${amount}) was due on ${due}. Renew to restore your classes.`,
                html: `<p>Your <strong>${planName}</strong> membership fee of <strong>${amount}</strong> was due on <strong>${due}</strong> and we haven't received it yet.</p>
                       <p>Renew any time to pick up where you left off — your progress and credits history are safe.</p>
                       <p><a href="${SITE_URL}/dashboard/billing" style="display:inline-block;padding:10px 18px;background:#4A6741;color:#fff;border-radius:6px;text-decoration:none">Renew my membership</a></p>`,
            };
    }
}

export async function sendFeeReminders(now = new Date()): Promise<{ checked: number; sent: number }> {
    const subs = await prisma.subscription.findMany({
        where: {
            provider: 'razorpay',
            familyOwnerId: null,
            amount: { gt: 0 },
            interval: { not: 'trial' },
            status: { in: ['ACTIVE', 'EXPIRED'] },
            pausedAt: null,
            renewalDate: { gte: new Date(now.getTime() - 6 * DAY), lte: new Date(now.getTime() + 3 * DAY) },
        },
        include: { user: { select: { id: true, name: true, email: true } } },
    });

    let sent = 0;
    for (const sub of subs) {
        const stage = stageFor(sub.renewalDate, sub.recurring, now);
        if (!stage) continue;
        // An auto-renewing plan that's already EXPIRED isn't going to charge.
        if (sub.recurring && sub.status !== 'ACTIVE') continue;

        try {
            await prisma.feeReminder.create({ data: { userId: sub.userId, renewalDate: sub.renewalDate, stage } });
        } catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue; // already sent
            throw err;
        }

        const planName = getPlan(sub.planKey).name;
        const amount = formatPrice(sub.amount, sub.currency);
        const msg = copy(stage, planName, amount, fmtDate(sub.renewalDate));
        const firstName = sub.user.name.split(' ')[0] || 'there';

        await Promise.allSettled([
            sendPush(sub.userId, { title: msg.title, body: msg.body, url: '/dashboard/billing', channelId: 'billing' }),
            sendEmail({
                to: sub.user.email,
                subject: `${msg.title} — Shakti Yoga Kendra`,
                html: emailLayout(`<p>Namaste ${firstName},</p>${msg.html}`),
            }),
        ]);
        sent += 1;
    }
    return { checked: subs.length, sent };
}
