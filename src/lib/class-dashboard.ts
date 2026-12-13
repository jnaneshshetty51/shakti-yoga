import type { ClassView, ClassesResponse } from "@/types/class";

/** Compare UTC instants, not a viewer's or the studio's calendar weekday. */
export function isDashboardClassOpen(cls: ClassView, now: number): boolean {
    return (
        !/^(cancelled|completed)$/i.test(cls.status) &&
        now >= Date.parse(cls.joinOpensAt) &&
        now <= Date.parse(cls.joinClosesAt)
    );
}

function orderedClasses(data: ClassesResponse): ClassView[] {
    return [...data.today, ...data.upcoming].sort(
        (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    );
}

export function nextDashboardClass(data: ClassesResponse, now: number): ClassView | null {
    const classes = orderedClasses(data);
    return classes.find((cls) => isDashboardClassOpen(cls, now)) ??
        classes.find((cls) => !/^(cancelled|completed)$/i.test(cls.status) && Date.parse(cls.startsAt) > now) ?? null;
}

export function splitDashboardClasses(data: ClassesResponse, now: number, timeZone: string) {
    const today: ClassView[] = [];
    const upcoming: ClassView[] = [];
    const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" });
    const localToday = dayFormatter.format(now);
    for (const cls of orderedClasses(data)) {
        if (isDashboardClassOpen(cls, now) || dayFormatter.format(Date.parse(cls.startsAt)) === localToday) {
            today.push(cls);
        } else if (Date.parse(cls.startsAt) > now) {
            upcoming.push(cls);
        }
    }
    return { today, upcoming };
}

export function formatDashboardClassTime(iso: string, timeZone: string) {
    return new Intl.DateTimeFormat("en-GB", {
        timeZone, weekday: "short", day: "numeric", month: "short",
        hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short",
    }).format(new Date(iso));
}
