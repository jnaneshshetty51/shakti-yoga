/**
 * Class notifications run by the Worker cron (see worker.ts):
 *  - sendDailyClassEmails: morning email listing today's Everyday Yoga classes
 *  - sendClassStartPush: push ~15 min before each class, once per instance
 */
import { prisma } from '@/lib/prisma';
import { SITE_URL } from '@/lib/site';
import { eligibleEverydayMembers } from '@/lib/class-access';
import { istParts, ensureInstances } from '@/lib/class-schedule';
import { sendEmail, emailLayout, isEmailConfigured } from '@/lib/email';
import { sendPush } from '@/lib/push';

const LEAD_MIN = 15;
const WINDOW_MIN = 6; // must exceed the cron interval so nothing slips through

/** Morning email with today's classes. */
export async function sendDailyClassEmails() {
    if (!isEmailConfigured()) {
        return { sent: 0, skipped: 'email not configured' };
    }

    await ensureInstances(2).catch(() => { });

    const now = new Date();
    const today = istParts(now);

    // Today's remaining Everyday Yoga instances (start still ahead, or within the last hour).
    const instances = await prisma.classInstance.findMany({
        where: {
            status: { not: 'Cancelled' },
            date: { gte: new Date(now.getTime() - 3_600_000) },
            batch: { active: true, planType: 'EVERYDAY_YOGA' },
        },
        include: { batch: { include: { teacher: { select: { name: true } } } } },
        orderBy: { date: 'asc' },
    });
    const todays = instances.filter((i) => {
        const d = istParts(i.date);
        return d.year === today.year && d.month1 === today.month1 && d.day === today.day;
    });

    if (todays.length === 0) {
        return { sent: 0 };
    }

    const lines = todays
        .map((i) => {
            const start = new Date(i.date).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
            const end = new Date(i.date.getTime() + i.batch.durationMin * 60_000).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
            return `<li><strong>${i.batch.name}</strong> — ${start}–${end} IST with ${i.batch.teacher.name}</li>`;
        })
        .join('');

    const members = await eligibleEverydayMembers();

    console.log(`[class-reminders] ${new Date().toISOString()} — ${todays.length} class(es), ${members.length} recipient(s)`);

    let sent = 0;
    for (const m of members) {
        const ok = await sendEmail({
            to: m.email,
            subject: `Today's yoga class`,
            html: emailLayout(
                `<p>Good morning ${m.name.split(' ')[0] || 'there'},</p>
                 <p>Today's live class${todays.length > 1 ? 'es' : ''}:</p>
                 <ul>${lines}</ul>
                 <p><a href="${SITE_URL}/dashboard" style="color:#4A6741;font-weight:bold">Open your dashboard</a> a few minutes before the start time and tap <strong>Join Google Meet</strong>.</p>
                 <p>See you on the mat. 🧘</p>`,
            ),
        });
        if (ok) sent++;
    }
    console.log(`[class-reminders] delivered ${sent}/${members.length}`);
    return { sent };
}

/** "Class starting soon" push; a Setting row per instance stops double sends. */
export async function sendClassStartPush() {
    await ensureInstances(1).catch(() => {});

    const now = Date.now();
    const from = new Date(now + (LEAD_MIN - WINDOW_MIN) * 60_000);
    const to = new Date(now + (LEAD_MIN + WINDOW_MIN) * 60_000);

    const instances = await prisma.classInstance.findMany({
        where: {
            date: { gte: from, lte: to },
            status: { not: 'Cancelled' },
            batch: { active: true, planType: 'EVERYDAY_YOGA' },
        },
        include: { batch: { include: { teacher: { select: { name: true } } } } },
    });

    if (instances.length === 0) {
        return { pushed: 0 };
    }

    const members = await eligibleEverydayMembers();
    const userIds = members.map((m) => m.id);

    let pushed = 0;
    for (const inst of instances) {
        const key = `class_push:${inst.id}`;
        const already = await prisma.setting.findUnique({ where: { key } });
        if (already) continue;

        // Claim it first so a slow send can't double-fire on the next tick.
        await prisma.setting.create({ data: { key, value: new Date().toISOString() } });

        const start = inst.date.toLocaleTimeString('en-IN', {
            hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
        });
        await sendPush(userIds, {
            title: `${inst.batch.name} starts at ${start} IST`,
            body: `Your class with ${inst.batch.teacher.name} begins in about ${LEAD_MIN} minutes. Tap to join.`,
            url: '/dashboard/classes',
            channelId: 'classes',
        });
        console.log(`[class-push] ${new Date().toISOString()} — pushed ${inst.batch.name} to ${userIds.length} member(s)`);
        pushed++;
    }
    return { pushed };
}
