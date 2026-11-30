import { prisma } from '@/lib/prisma';
import { offsetMinutesFor } from '@/lib/timezone';
import { getHabitSummary } from '@/lib/habits';
import { sendPush } from '@/lib/push';

export interface AchievementDef {
    key: string;
    title: string;
    description: string;
    icon: string; // emoji
    /**
     * ₹ credited to the member's wallet (User.referralCreditBalance) the first
     * time this badge is earned — taken off their next membership payment at
     * checkout, like referral credit. One-time per badge per member.
     */
    rewardInr?: number;
}

/** Badge catalogue. Order = display order. */
export const ACHIEVEMENTS: AchievementDef[] = [
    { key: 'first_class', title: 'First breath', description: 'Attended your first class', icon: '🌱' },
    { key: 'classes_10', title: 'Finding a rhythm', description: 'Attended 10 classes', icon: '🌿' },
    { key: 'classes_50', title: 'Devoted', description: 'Attended 50 classes', icon: '🌳' },
    { key: 'streak_4', title: 'Four weeks strong', description: '4-week attendance streak', icon: '🔥' },
    { key: 'streak_12', title: 'Season of practice', description: '12-week attendance streak', icon: '☀️' },
    { key: 'first_practice', title: 'On your own mat', description: 'Completed a guided practice', icon: '🧘' },
    { key: 'practices_10', title: 'Home practice', description: 'Completed 10 guided practices', icon: '🕉️' },
    { key: 'first_save', title: 'Collector', description: 'Saved your first piece of content', icon: '🔖' },
    { key: 'saves_10', title: 'Curious mind', description: 'Saved 10 things to revisit', icon: '📚' },
    { key: 'first_comment', title: 'Part of the room', description: 'Left your first comment', icon: '💬' },
    { key: 'challenge_done', title: 'Challenge complete', description: 'Finished a community challenge', icon: '🏅' },
    // Daily habits (lib/habits) — the reward badges.
    { key: 'hydrated_7', title: 'Well watered', description: 'Hit your water goal 7 days in a row', icon: '💧', rewardInr: 50 },
    { key: 'steps_7', title: 'Steady steps', description: 'Walked 7,000+ steps 7 days in a row', icon: '🚶', rewardInr: 50 },
    { key: 'mindful_7', title: 'Still mind', description: '10 mindful minutes 7 days in a row', icon: '🪷', rewardInr: 50 },
    { key: 'perfect_day', title: 'Perfect day', description: 'Met every daily habit goal in one day', icon: '🌞', rewardInr: 25 },
    { key: 'steps_30', title: 'Walking sadhana', description: 'Walked 7,000+ steps 30 days in a row', icon: '🏔️', rewardInr: 150 },
    { key: 'perfect_30', title: 'Thirty perfect days', description: 'Met every habit goal on 30 days', icon: '🏆', rewardInr: 200 },
];

/** Total ₹ a member can ever earn from badges (shown in the app). */
export const MAX_BADGE_REWARD_INR = ACHIEVEMENTS.reduce((s, a) => s + (a.rewardInr ?? 0), 0);

const BY_KEY = new Map(ACHIEVEMENTS.map((a) => [a.key, a]));

const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** Start of this instant's calendar week (Monday), in the given timezone — not the server's UTC day. */
function weekStart(d: Date, offsetMinutes: number): number {
    const shifted = new Date(d.getTime() + offsetMinutes * 60_000);
    const x = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
    const dow = (new Date(x).getUTCDay() + 6) % 7;
    return x - dow * DAY - offsetMinutes * 60_000;
}

/**
 * Recompute which badges a member qualifies for and award any that are missing.
 * Cheap enough to call after a class join / save / comment / practice. Returns
 * the defs newly earned (for a toast), [] if none.
 */
export async function checkAchievements(userId: string): Promise<AchievementDef[]> {
    const [user, attendance, saves, comments, practices, challengesDone, existing] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
        prisma.classAttendance.findMany({ where: { userId }, select: { joinedAt: true } }),
        prisma.contentInteraction.count({ where: { userId, kind: 'save' } }),
        prisma.contentComment.count({ where: { userId } }),
        prisma.contentCompletion.count({ where: { userId } }),
        prisma.challengeParticipant.count({ where: { userId, completedAt: { not: null } } }),
        prisma.userAchievement.findMany({ where: { userId }, select: { key: true } }),
    ]);
    const habits = await getHabitSummary(userId, user?.timezone).catch(() => null);
    const habitStreak = (kind: string) => habits?.habits.find((h) => h.kind === kind)?.streak ?? 0;
    const offset = offsetMinutesFor(user?.timezone);

    const weeks = new Set(attendance.map((a) => weekStart(a.joinedAt, offset)));
    const thisWeek = weekStart(new Date(), offset);
    let streak = 0;
    let cursor = weeks.has(thisWeek) ? thisWeek : thisWeek - WEEK;
    while (weeks.has(cursor)) {
        streak += 1;
        cursor -= WEEK;
    }

    const earned = new Set(existing.map((e) => e.key));
    const qualifies: Record<string, boolean> = {
        first_class: attendance.length >= 1,
        classes_10: attendance.length >= 10,
        classes_50: attendance.length >= 50,
        streak_4: streak >= 4,
        streak_12: streak >= 12,
        first_practice: practices >= 1,
        practices_10: practices >= 10,
        first_save: saves >= 1,
        saves_10: saves >= 10,
        first_comment: comments >= 1,
        challenge_done: challengesDone >= 1,
        hydrated_7: habitStreak('water') >= 7,
        steps_7: habitStreak('steps') >= 7,
        mindful_7: habitStreak('mindful') >= 7,
        perfect_day: (habits?.perfectDays ?? 0) >= 1,
        steps_30: habitStreak('steps') >= 30,
        perfect_30: (habits?.perfectDays ?? 0) >= 30,
    };

    const toAward = Object.entries(qualifies)
        .filter(([key, ok]) => ok && !earned.has(key))
        .map(([key]) => key);

    if (toAward.length === 0) return [];

    // Award one at a time so a badge's wallet reward is credited exactly once,
    // in the same transaction as the badge row — a concurrent check that loses
    // the unique (userId, key) race credits nothing.
    const awarded: AchievementDef[] = [];
    for (const key of toAward) {
        const def = BY_KEY.get(key);
        if (!def) continue;
        try {
            await prisma.$transaction(async (tx) => {
                await tx.userAchievement.create({ data: { userId, key } });
                if (def.rewardInr && def.rewardInr > 0) {
                    await tx.user.update({
                        where: { id: userId },
                        data: { referralCreditBalance: { increment: def.rewardInr } },
                    });
                }
            });
            awarded.push(def);
        } catch (err) {
            if ((err as { code?: string })?.code === 'P2002') continue; // already awarded elsewhere
            throw err;
        }
    }

    const rewarded = awarded.filter((a) => a.rewardInr);
    if (rewarded.length) {
        const total = rewarded.reduce((s, a) => s + (a.rewardInr ?? 0), 0);
        void sendPush(userId, {
            title: `${rewarded[0].icon} Badge earned: ${rewarded[0].title}`,
            body: `₹${total} has been added to your wallet — it comes off your next membership payment.`,
            url: '/progress',
            channelId: 'default',
        }).catch(() => {});
    }

    return awarded;
}

export function achievementDef(key: string): AchievementDef | undefined {
    return BY_KEY.get(key);
}
