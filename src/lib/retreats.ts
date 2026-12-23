import { prisma } from "@/lib/prisma";
import {
    resolveRetreatsOverview,
    type RetreatCohortSource,
    type RetreatsOverview,
} from "@/lib/retreats-shared";

/** Load all retreat rows needed to resolve canonical dates, availability, and CTAs from one place. */
export async function getRetreatsOverview(now: Date = new Date()): Promise<RetreatsOverview> {
    const rows = await prisma.retreat.findMany({
        select: {
            id: true,
            kind: true,
            name: true,
            location: true,
            startDate: true,
            endDate: true,
            description: true,
            capacity: true,
            price: true,
            currency: true,
            status: true,
        },
        orderBy: { startDate: "asc" },
    });

    const mapped: RetreatCohortSource[] = rows.map((r) => ({
        ...r,
        kind: String(r.kind),
        status: String(r.status),
    }));

    return resolveRetreatsOverview(mapped, now);
}
