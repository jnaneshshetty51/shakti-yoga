import { prisma } from '@/lib/prisma';
import { localDayKey } from '@/lib/timezone';

/**
 * Daily wellness habits for the app's gamification: water, steps (manual or
 * synced from Apple Health / Health Connect) and mindful minutes. One HabitLog
 * row per member, local day and habit; badges for streaks live in
 * lib/achievements.
 */

export type HabitKind = 'water' | 'steps' | 'mindful';

export interface HabitDef {
    kind: HabitKind;
    label: string;
    unit: string;
    goal: number;
    /** Hard cap per day — anything above is clamped (typos, spoofed syncs). */
    max: number;
    icon: string;
}

export const HABITS: HabitDef[] = [
    { kind: 'water', label: 'Water', unit: 'glasses', goal: 8, max: 30, icon: '💧' },
    { kind: 'steps', label: 'Walking', unit: 'steps', goal: 7000, max: 60000, icon: '🚶' },
    { kind: 'mindful', label: 'Mindful minutes', unit: 'min', goal: 10, max: 300, icon: '🧘' },
];

export const HABIT_BY_KIND = new Map(HABITS.map((h) => [h.kind, h]));
export const HABIT_SOURCES = ['manual', 'apple_health', 'health_connect'] as const;
export type HabitSource = (typeof HABIT_SOURCES)[number];

const DAY = 86_400_000;

export function isHabitKind(v: unknown): v is HabitKind {
    return typeof v === 'string' && HABIT_BY_KIND.has(v as HabitKind);
}

/** The member's "today" and "yesterday" — the only days a log may be written for. */
export function writableDays(timezone: string | null | undefined, now = new Date()): string[] {
    return [localDayKey(now, timezone), localDayKey(new Date(now.getTime() - DAY), timezone)];
}

export async function setHabit(
    userId: string,
    day: string,
    kind: HabitKind,
    value: number,
    source: HabitSource,
): Promise<number> {
    const def = HABIT_BY_KIND.get(kind)!;
    const v = Math.max(0, Math.min(def.max, Math.round(value)));
    const row = await prisma.habitLog.upsert({
        where: { userId_day_kind: { userId, day, kind } },
        create: { userId, day, kind, value: v, source },
        update: { value: v, source },
    });
    return row.value;
}

/** Consecutive days (ending today, or yesterday if today isn't done yet) on which `pred(day)` held. */
function streakOf(daysMet: Set<string>, today: string): number {
    let streak = 0;
    let cursor = new Date(`${today}T00:00:00Z`).getTime();
    if (!daysMet.has(today)) cursor -= DAY;
    while (daysMet.has(new Date(cursor).toISOString().slice(0, 10))) {
        streak += 1;
        cursor -= DAY;
    }
    return streak;
}

export interface HabitSummary {
    today: string;
    habits: (HabitDef & { value: number; source: string | null; done: boolean; streak: number })[];
    /** Last 7 local days, oldest first: how many of the 3 goals were met. */
    week: { day: string; goalsMet: number }[];
    /** Days (all time, last 120) on which every goal was met. */
    perfectDays: number;
}

export async function getHabitSummary(userId: string, timezone: string | null | undefined, now = new Date()): Promise<HabitSummary> {
    const today = localDayKey(now, timezone);
    const since = localDayKey(new Date(now.getTime() - 120 * DAY), timezone);
    const logs = await prisma.habitLog.findMany({
        where: { userId, day: { gte: since } },
        select: { day: true, kind: true, value: true, source: true },
    });

    const metByKind = new Map<HabitKind, Set<string>>(HABITS.map((h) => [h.kind, new Set<string>()]));
    const metCountByDay = new Map<string, number>();
    for (const l of logs) {
        const def = HABIT_BY_KIND.get(l.kind as HabitKind);
        if (!def || l.value < def.goal) continue;
        metByKind.get(def.kind)!.add(l.day);
        metCountByDay.set(l.day, (metCountByDay.get(l.day) ?? 0) + 1);
    }

    const habits = HABITS.map((h) => {
        const todayLog = logs.find((l) => l.day === today && l.kind === h.kind);
        const value = todayLog?.value ?? 0;
        return { ...h, value, source: todayLog?.source ?? null, done: value >= h.goal, streak: streakOf(metByKind.get(h.kind)!, today) };
    });

    const week = Array.from({ length: 7 }, (_, i) => {
        const day = new Date(new Date(`${today}T00:00:00Z`).getTime() - (6 - i) * DAY).toISOString().slice(0, 10);
        return { day, goalsMet: metCountByDay.get(day) ?? 0 };
    });

    const perfectDays = [...metCountByDay.values()].filter((n) => n >= HABITS.length).length;
    return { today, habits, week, perfectDays };
}

/** Atomically add to a habit for a day (e.g. a finished guided practice → mindful minutes). */
export async function addToHabit(userId: string, day: string, kind: HabitKind, delta: number): Promise<void> {
    const def = HABIT_BY_KIND.get(kind)!;
    const d = Math.max(0, Math.round(delta));
    if (!d) return;
    await prisma.habitLog.upsert({
        where: { userId_day_kind: { userId, day, kind } },
        create: { userId, day, kind, value: Math.min(def.max, d) },
        update: { value: { increment: d } },
    });
    // Keep within the daily cap without a read-modify-write race.
    await prisma.habitLog.updateMany({ where: { userId, day, kind, value: { gt: def.max } }, data: { value: def.max } });
}
