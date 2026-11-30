import { prisma } from "@/lib/prisma";

/**
 * Homepage "Reviews on Google" — curated Google Business reviews (admin →
 * Content → Google Reviews) under the overall rating set in Pages CMS. Shows
 * nothing invented: with no reviews entered it renders only the Google link
 * (if set), or nothing at all.
 */

const GOOGLE_G = (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 38.2 44 33 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
);

function Stars({ n, className = "" }: { n: number; className?: string }) {
    return (
        <span className={`text-[#F4B400] tracking-tight ${className}`} aria-label={`${n} out of 5 stars`}>
            {"★".repeat(Math.round(n))}
            <span className="text-text/20">{"★".repeat(5 - Math.round(n))}</span>
        </span>
    );
}

async function getReviews() {
    try {
        return await prisma.googleReview.findMany({
            where: { published: true },
            orderBy: [{ sortOrder: "asc" }, { reviewedAt: "desc" }],
            take: 6,
        });
    } catch {
        return [];
    }
}

export default async function GoogleReviews({
    rating,
    count,
    url,
}: {
    rating?: string;
    count?: string;
    url?: string;
}) {
    const reviews = await getReviews();
    const ratingNum = Number(rating);
    const hasRating = Number.isFinite(ratingNum) && ratingNum > 0 && ratingNum <= 5;
    if (reviews.length === 0 && !url) return null;

    return (
        <section className="py-14 sm:py-20 px-4 sm:px-8 bg-accent/30" aria-labelledby="google-reviews-title">
            <div className="max-w-6xl mx-auto">
                <div className="flex flex-col items-center text-center mb-10 sm:mb-12">
                    <p className="inline-flex items-center gap-2 font-sans text-xs font-bold uppercase tracking-[0.2em] text-secondary">
                        {GOOGLE_G} Reviews on Google
                    </p>
                    <h2 id="google-reviews-title" className="mt-3 font-serif text-3xl md:text-4xl text-primary">
                        What our students say
                    </h2>
                    {hasRating && (
                        <p className="mt-3 flex items-center gap-2 font-sans text-text/70">
                            <span className="font-serif text-2xl text-text">{ratingNum.toFixed(1)}</span>
                            <Stars n={ratingNum} className="text-lg" />
                            {count && <span className="text-sm">· {count} Google reviews</span>}
                        </p>
                    )}
                </div>

                {reviews.length > 0 && (
                    <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                        {reviews.map((r) => (
                            <li key={r.id} className="flex flex-col rounded-2xl bg-white p-6 shadow-sm border border-primary/10">
                                <div className="flex items-center gap-3">
                                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-serif font-bold text-primary">
                                        {r.authorPhoto ? (
                                            // eslint-disable-next-line @next/next/no-img-element -- small uploaded avatar
                                            <img src={r.authorPhoto} alt="" className="h-full w-full object-cover" />
                                        ) : (
                                            r.authorName.trim().charAt(0).toUpperCase()
                                        )}
                                    </span>
                                    <div className="min-w-0">
                                        <p className="truncate font-sans font-semibold text-text">{r.authorName}</p>
                                        <p className="text-xs text-text/50">
                                            <Stars n={r.rating} />
                                            {r.reviewedAt && (
                                                <span className="ml-2">
                                                    {r.reviewedAt.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                                                </span>
                                            )}
                                        </p>
                                    </div>
                                    <span className="ml-auto shrink-0">{GOOGLE_G}</span>
                                </div>
                                <p className="mt-4 font-sans text-sm sm:text-[15px] leading-relaxed text-text/80 line-clamp-[8]">{r.text}</p>
                            </li>
                        ))}
                    </ul>
                )}

                {url && (
                    <div className="mt-10 text-center">
                        <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 rounded-full border-2 border-primary px-6 py-3 font-sans text-sm font-bold uppercase tracking-widest text-primary transition-colors hover:bg-primary hover:text-white"
                        >
                            {GOOGLE_G} See all reviews on Google
                        </a>
                    </div>
                )}
            </div>
        </section>
    );
}
