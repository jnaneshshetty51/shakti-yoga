export const RETREAT_WAITLIST_COPY = "Next dates to be announced";

export type RetreatAvailabilityState = "confirmed_future" | "past" | "undated";
export type RetreatKey = "rishikesh" | "udupi";

export interface RetreatCohortSource {
    id: string;
    kind: string;
    name: string;
    location: string | null;
    startDate: Date | string;
    endDate: Date | string;
    description?: string | null;
    capacity?: number | null;
    price?: number | null;
    currency?: string;
    status: string;
}

export interface ResolvedCohortOption {
    id: string;
    name: string;
    label: string;
    startDateIso: string;
    endDateIso: string;
    seasonLabel: string;
    location: string | null;
    capacity: number | null;
    price: number | null;
    currency: string;
}

export interface ResolvedFlagshipRetreat {
    key: RetreatKey;
    tag: string;
    title: string;
    location: string;
    image: string | null;
    highlights: string[];
    detailHref: string | null;
    waitlistInterest: string;
    waitlistHref: string;
    state: RetreatAvailabilityState;
    dateLabel: string;
    seasonEyebrow: string;
    badgeLabel: string;
    ctaMode: "reserve" | "waitlist";
    ctaLabel: string;
    canReserve: boolean;
    confirmedCohorts: ResolvedCohortOption[];
}

export interface HomepageRetreatSummary {
    hasConfirmedFuture: boolean;
    state: RetreatAvailabilityState;
    dateSummary: string;
    footerMeta: string;
    footerCtaLabel: string;
    primaryHref: string;
    sectionCtaLabel: string;
}

export interface RetreatsOverview {
    generatedAtIso: string;
    flagships: {
        rishikesh: ResolvedFlagshipRetreat;
        udupi: ResolvedFlagshipRetreat;
    };
    flagshipList: ResolvedFlagshipRetreat[];
    homepage: HomepageRetreatSummary;
}

interface FlagshipDefinition {
    key: RetreatKey;
    tag: string;
    title: string;
    location: string;
    image: string | null;
    detailHref: string | null;
    waitlistInterest: string;
    waitlistHref: string;
    reserveCtaLabel: string;
    highlights: string[];
}

const FLAGSHIP_DEFINITIONS: Record<RetreatKey, FlagshipDefinition> = {
    rishikesh: {
        key: "rishikesh",
        tag: "In-Person Immersion",
        title: "Rishikesh Himalayan Sadhana Retreat",
        location: "Rishikesh, Uttarakhand, India",
        image: null,
        detailHref: "/retreats/rishikesh-yoga-retreat",
        waitlistInterest: "Rishikesh Himalayan Sadhana",
        waitlistHref: "/retreats?interest=Rishikesh+Himalayan+Sadhana#inquiry-form",
        reserveCtaLabel: "Explore 7-Day Journey & Reserve →",
        highlights: [
            "Dawn meditation & Ganga Aarti reflections",
            "Advanced Pranayama & Kriya Sadhana with Acharya Swasthik",
            "Silent contemplative mountain walks & Ayurvedic meals",
            "Intimate cohort limited to 14 participants",
        ],
    },
    udupi: {
        key: "udupi",
        tag: "Coastal Immersion",
        title: "Udupi Prana & Spine Restoration Retreat",
        location: "Doddangudde Sanctuary, Udupi, Karnataka",
        image: "/workshops/workshop.webp",
        detailHref: null,
        waitlistInterest: "Udupi Prana & Spine Restoration",
        waitlistHref: "/retreats?interest=Udupi+Prana+%26+Spine+Restoration#inquiry-form",
        reserveCtaLabel: "View Confirmed Dates & Enquire →",
        highlights: [
            "1:1 structural alignment & therapeutic spine decompression",
            "Authentic South Indian Sattvic culinary workshop",
            "Daily Temple & coastal morning walking meditations",
            "Personalised post-retreat recovery blueprint",
        ],
    },
};

function toDate(value: Date | string): Date {
    return value instanceof Date ? value : new Date(value);
}

/** Format a retreat's dates consistently in IST across homepage, listing, detail, and APIs. */
export function formatCohortDateRange(startDate: Date | string, endDate: Date | string): string {
    const start = toDate(startDate);
    const end = toDate(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return RETREAT_WAITLIST_COPY;
    }

    const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
    const opts: Intl.DateTimeFormatOptions = {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
    };
    const startLabel = start.toLocaleDateString("en-IN", opts);
    const endLabel = end.toLocaleDateString("en-IN", opts);

    return dayKeyFmt.format(start) === dayKeyFmt.format(end)
        ? startLabel
        : `${startLabel} – ${endLabel}`;
}

export function formatCohortSeasonLabel(startDate: Date | string): string {
    const start = toDate(startDate);
    if (Number.isNaN(start.getTime())) return "Confirmed Cohort";
    const monthYear = start.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "Asia/Kolkata",
    });
    return `${monthYear} Cohort`;
}

/** A cohort is open for reservation only if published and its start date is strictly in the future. */
export function isConfirmedFutureCohort(
    cohort: Pick<RetreatCohortSource, "status" | "startDate" | "endDate">,
    now: Date = new Date(),
): boolean {
    if (cohort.status !== "PUBLISHED") return false;
    const start = toDate(cohort.startDate);
    const end = toDate(cohort.endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
    return end.getTime() >= start.getTime() && start.getTime() > now.getTime();
}

export function matchesRetreatKey(
    cohort: Pick<RetreatCohortSource, "kind" | "name" | "location">,
    key: RetreatKey,
): boolean {
    if (cohort.kind !== "RETREAT") return false;
    const text = `${cohort.name} ${cohort.location ?? ""}`.toLowerCase();
    return text.includes(key);
}

export function resolveFlagshipRetreat(
    key: RetreatKey,
    allRetreats: RetreatCohortSource[],
    now: Date = new Date(),
): ResolvedFlagshipRetreat {
    const def = FLAGSHIP_DEFINITIONS[key];
    const matching = allRetreats.filter((r) => matchesRetreatKey(r, key));
    const future = matching
        .filter((r) => isConfirmedFutureCohort(r, now))
        .sort((a, b) => toDate(a.startDate).getTime() - toDate(b.startDate).getTime());

    if (future.length > 0) {
        const confirmedCohorts: ResolvedCohortOption[] = future.map((r) => ({
            id: r.id,
            name: r.name,
            label: formatCohortDateRange(r.startDate, r.endDate),
            startDateIso: toDate(r.startDate).toISOString(),
            endDateIso: toDate(r.endDate).toISOString(),
            seasonLabel: formatCohortSeasonLabel(r.startDate),
            location: r.location,
            capacity: r.capacity ?? null,
            price: r.price ?? null,
            currency: r.currency ?? "INR",
        }));

        const primary = confirmedCohorts[0];
        const dateLabel = primary.label;

        return {
            key: def.key,
            tag: def.tag,
            title: def.title,
            location: def.location,
            image: def.image,
            highlights: def.highlights,
            detailHref: def.detailHref ?? `/retreats/${primary.id}`,
            waitlistInterest: def.waitlistInterest,
            waitlistHref: def.waitlistHref,
            state: "confirmed_future",
            dateLabel,
            seasonEyebrow: `Upcoming Cohort · ${dateLabel}`,
            badgeLabel: "Open for Applications",
            ctaMode: "reserve",
            ctaLabel: def.reserveCtaLabel,
            canReserve: true,
            confirmedCohorts,
        };
    }

    const state: RetreatAvailabilityState = matching.length > 0 ? "past" : "undated";

    return {
        key: def.key,
        tag: def.tag,
        title: def.title,
        location: def.location,
        image: def.image,
        highlights: def.highlights,
        detailHref: def.detailHref,
        waitlistInterest: def.waitlistInterest,
        waitlistHref: def.waitlistHref,
        state,
        dateLabel: RETREAT_WAITLIST_COPY,
        seasonEyebrow: RETREAT_WAITLIST_COPY,
        badgeLabel: "Waitlist Open",
        ctaMode: "waitlist",
        ctaLabel: "Join Waitlist →",
        canReserve: false,
        confirmedCohorts: [],
    };
}

export function resolveRetreatsOverview(
    allRetreats: RetreatCohortSource[],
    now: Date = new Date(),
): RetreatsOverview {
    const rishikesh = resolveFlagshipRetreat("rishikesh", allRetreats, now);
    const udupi = resolveFlagshipRetreat("udupi", allRetreats, now);

    let homepage: HomepageRetreatSummary;
    if (rishikesh.canReserve && udupi.canReserve) {
        homepage = {
            hasConfirmedFuture: true,
            state: "confirmed_future",
            dateSummary: `${rishikesh.dateLabel} · ${udupi.dateLabel}`,
            footerMeta: `Rishikesh: ${rishikesh.dateLabel} · Udupi: ${udupi.dateLabel}`,
            footerCtaLabel: "View Dates & Reserve →",
            primaryHref: "/retreats#retreat-immersions",
            sectionCtaLabel: "Explore Upcoming Experiences →",
        };
    } else if (rishikesh.canReserve) {
        homepage = {
            hasConfirmedFuture: true,
            state: "confirmed_future",
            dateSummary: rishikesh.dateLabel,
            footerMeta: `Rishikesh · ${rishikesh.dateLabel}`,
            footerCtaLabel: "View Dates & Reserve →",
            primaryHref: "/retreats/rishikesh-yoga-retreat",
            sectionCtaLabel: "Explore Upcoming Experiences →",
        };
    } else if (udupi.canReserve) {
        homepage = {
            hasConfirmedFuture: true,
            state: "confirmed_future",
            dateSummary: udupi.dateLabel,
            footerMeta: `Udupi · ${udupi.dateLabel}`,
            footerCtaLabel: "View Confirmed Dates →",
            primaryHref: "/retreats#retreat-immersions",
            sectionCtaLabel: "Explore Upcoming Experiences →",
        };
    } else {
        const fallbackState: RetreatAvailabilityState =
            rishikesh.state === "past" || udupi.state === "past" ? "past" : "undated";
        homepage = {
            hasConfirmedFuture: false,
            state: fallbackState,
            dateSummary: RETREAT_WAITLIST_COPY,
            footerMeta: `Rishikesh & Udupi · ${RETREAT_WAITLIST_COPY}`,
            footerCtaLabel: "Join Waitlist →",
            primaryHref: "/retreats#inquiry-form",
            sectionCtaLabel: "Explore Retreats & Waitlist →",
        };
    }

    return {
        generatedAtIso: now.toISOString(),
        flagships: { rishikesh, udupi },
        flagshipList: [rishikesh, udupi],
        homepage,
    };
}

/** Validate a booking submission against resolved confirmed future Rishikesh cohorts. */
export function findValidRishikeshCohortForBooking(
    cohorts: ResolvedCohortOption[],
    requestedCohortId?: string | null,
    requestedCohortLabel?: string | null,
): ResolvedCohortOption | null {
    if (cohorts.length === 0) return null;
    if (requestedCohortId) {
        const byId = cohorts.find((c) => c.id === requestedCohortId);
        if (byId) return byId;
    }
    if (requestedCohortLabel) {
        const normalized = requestedCohortLabel.trim();
        const byLabel = cohorts.find((c) => c.label === normalized);
        if (byLabel) return byLabel;
    }
    return null;
}
