import Link from "next/link";
import Image from "next/image";
import { getPublishedUpdates, formatUpdateDate, type SiteUpdateCard } from "@/lib/site-updates";

/** Homepage "Recent updates" — latest news published from /admin → Content → Recent Updates. */
export function UpdateCard({ u }: { u: SiteUpdateCard }) {
    return (
        <Link
            href={`/updates/${u.slug}`}
            className="group flex flex-col overflow-hidden rounded-2xl border border-primary/10 bg-white shadow-sm transition-shadow hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
            <div className="relative aspect-[16/9] w-full bg-primary/10">
                {u.imageUrl ? (
                    <Image src={u.imageUrl} alt="" fill className="object-cover transition-transform duration-500 group-hover:scale-[1.03]" sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" />
                ) : (
                    <div className="flex h-full w-full items-center justify-center font-serif text-2xl text-primary/40">Shakti Yoga Kendra</div>
                )}
                {u.hasVideo && (
                    <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-semibold text-white">
                        <svg viewBox="0 0 24 24" className="h-3 w-3 fill-current" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
                        Video
                    </span>
                )}
            </div>
            <div className="flex flex-1 flex-col p-5 sm:p-6">
                <p className="font-sans text-xs uppercase tracking-widest text-secondary">{formatUpdateDate(u.publishedAt)}</p>
                <h3 className="mt-2 font-serif text-xl text-text group-hover:text-primary">{u.title}</h3>
                <p className="mt-2 flex-1 font-sans text-sm leading-relaxed text-text/70 line-clamp-3">{u.excerpt}</p>
                <span className="mt-4 font-sans text-xs font-bold uppercase tracking-widest text-primary">Read more →</span>
            </div>
        </Link>
    );
}

export default async function RecentUpdates() {
    const updates = await getPublishedUpdates(3);
    if (updates.length === 0) return null;

    return (
        <section className="px-4 py-14 sm:px-8 sm:py-20 bg-background" aria-labelledby="recent-updates-title">
            <div className="mx-auto max-w-6xl">
                <div className="mb-8 sm:mb-10 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <p className="font-sans text-xs font-bold uppercase tracking-[0.2em] text-secondary">News from the Kendra</p>
                        <h2 id="recent-updates-title" className="mt-2 font-serif text-3xl md:text-4xl text-primary">Recent updates</h2>
                    </div>
                    <Link href="/updates" className="font-sans text-sm font-bold uppercase tracking-widest text-primary hover:text-secondary">
                        All updates →
                    </Link>
                </div>
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {updates.map((u) => (
                        <UpdateCard key={u.id} u={u} />
                    ))}
                </div>
            </div>
        </section>
    );
}
