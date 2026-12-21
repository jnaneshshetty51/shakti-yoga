import Link from "next/link";
import type { Metadata } from "next";
import { CATEGORY_LABEL } from "@/lib/content";
import { queryJournalListing, type JournalCard } from "@/lib/journal";
import type { ContentCategory } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "The Shakti Journal",
    description: "Articles on yoga, mindfulness, therapeutic practice and finding balance in a busy life.",
    alternates: { canonical: "/blog" },
};

function formatDate(d: Date) {
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(d);
}

function hrefFor(category?: string | null, tag?: string | null, page?: number) {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (tag) params.set("tag", tag);
    if (page && page > 1) params.set("page", String(page));
    const qs = params.toString();
    return qs ? `/blog?${qs}` : "/blog";
}

function visiblePages(current: number, total: number): (number | "ellipsis")[] {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages = new Set<number>([1, total, current - 1, current, current + 1]);
    const sorted = [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
    const out: (number | "ellipsis")[] = [];
    for (let i = 0; i < sorted.length; i++) {
        if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push("ellipsis");
        out.push(sorted[i]);
    }
    return out;
}

export default async function BlogPage(props: {
    searchParams: Promise<{ category?: string; tag?: string; page?: string }>;
}) {
    const { category, tag, page: pageParam } = await props.searchParams;

    let posts: JournalCard[] = [];
    let categoriesWithPosts: ContentCategory[] = [];
    let activeCategory: ContentCategory | null = null;
    let activeTag: string | null = null;
    let page = 1;
    let pageSize = 12;
    let totalCount = 0;
    let totalPages = 1;

    try {
        const result = await queryJournalListing({ category, tag, page: pageParam });
        posts = result.posts;
        categoriesWithPosts = result.categories;
        activeCategory = result.activeCategory;
        activeTag = result.activeTag;
        page = result.page;
        pageSize = result.pageSize;
        totalCount = result.totalCount;
        totalPages = result.totalPages;
    } catch {
        // DB unavailable at build/revalidate — render the empty state; ISR retries.
    }

    const rangeStart = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
    const rangeEnd = Math.min(totalCount, page * pageSize);

    return (
        <main className="min-h-screen bg-white">
            {/* Hero Section */}
            <section className="bg-secondary/10 py-20 px-4">
                <div className="max-w-4xl mx-auto text-center">
                    <span className="text-secondary font-bold uppercase tracking-widest text-sm mb-4 block">The Shakti Journal</span>
                    <h1 className="font-serif text-4xl md:text-5xl text-primary mb-6">Wisdom for Modern Life</h1>
                    <p className="text-lg text-text/70 max-w-2xl mx-auto">
                        Explore articles on yoga, mindfulness, health, and finding balance in a busy world.
                    </p>
                </div>
            </section>

            {categoriesWithPosts.length > 1 && (
                <div className="max-w-6xl mx-auto px-4 pt-12 flex flex-wrap justify-center gap-2">
                    <Link
                        href={hrefFor(undefined, activeTag)}
                        className={`px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest transition-colors ${!activeCategory ? "bg-secondary text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
                    >
                        All
                    </Link>
                    {categoriesWithPosts.map((c) => (
                        <Link
                            key={c}
                            href={hrefFor(c, activeTag)}
                            className={`px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest transition-colors ${activeCategory === c ? "bg-secondary text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
                        >
                            {CATEGORY_LABEL[c] ?? c}
                        </Link>
                    ))}
                </div>
            )}

            {activeTag && (
                <div className="max-w-6xl mx-auto px-4 pt-6 text-center text-sm text-text/60">
                    Tagged <span className="font-semibold text-text">#{activeTag}</span> · <Link href={hrefFor(activeCategory)} className="underline hover:text-secondary">clear</Link>
                </div>
            )}

            {/* Blog Grid */}
            <section className="py-20 px-4">
                <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-10">
                    {posts.length === 0 && (
                        <p className="text-text/60 italic col-span-full text-center">No articles found.</p>
                    )}
                    {posts.map((post) => (
                        <article key={post.id} className="group cursor-pointer">
                            <Link href={`/blog/${post.slug ?? post.id}`}>
                                <div className="bg-gray-50 aspect-[4/3] rounded-lg mb-6 overflow-hidden relative flex items-center justify-center border border-gray-100">
                                    {post.imageUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={post.imageUrl} alt={post.title} className="w-full h-full object-contain" />
                                    ) : (
                                        <div className="w-full h-full bg-gray-100 flex items-center justify-center text-gray-400 font-serif text-4xl">
                                            {post.title.charAt(0)}
                                        </div>
                                    )}
                                    <div className="absolute top-4 left-4 bg-white/90 backdrop-blur px-3 py-1 rounded text-xs font-bold uppercase tracking-widest text-secondary shadow-sm">
                                        {CATEGORY_LABEL[post.category] ?? post.category}
                                    </div>
                                </div>
                                <div className="space-y-3">
                                    <div className="text-xs text-gray-500 uppercase tracking-widest flex items-center justify-between flex-wrap gap-1">
                                        <span>{formatDate(post.publishedAt ?? post.createdAt)} · {post.readMinutes} min read</span>
                                        {post.author && post.author !== "Shakti Yoga" && (
                                            <span className="text-secondary font-semibold normal-case">By {post.author}</span>
                                        )}
                                    </div>
                                    <h2 className="font-serif text-2xl text-gray-800 group-hover:text-primary transition-colors">
                                        {post.title}
                                    </h2>
                                    <p className="text-text/70 line-clamp-3">
                                        {post.excerpt}
                                    </p>
                                    <div className="pt-2 flex items-center justify-between">
                                        <div className="text-secondary font-bold uppercase tracking-widest text-xs group-hover:underline">
                                            Read Article →
                                        </div>
                                    </div>
                                </div>
                            </Link>
                        </article>
                    ))}
                </div>

                {totalPages > 1 && (
                    <nav
                        aria-label="Journal pagination"
                        className="max-w-6xl mx-auto mt-16 pt-8 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm"
                    >
                        <p className="text-text/60 text-xs uppercase tracking-wider">
                            Showing {rangeStart}–{rangeEnd} of {totalCount} articles
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            {page > 1 ? (
                                <Link
                                    href={hrefFor(activeCategory, activeTag, page - 1)}
                                    className="px-4 py-2 rounded-full border border-gray-200 text-xs font-bold uppercase tracking-widest text-gray-700 hover:border-secondary hover:text-secondary transition-colors"
                                >
                                    ← Newer
                                </Link>
                            ) : (
                                <span className="px-4 py-2 rounded-full border border-gray-100 text-xs font-bold uppercase tracking-widest text-gray-300">
                                    ← Newer
                                </span>
                            )}

                            {visiblePages(page, totalPages).map((entry, idx) =>
                                entry === "ellipsis" ? (
                                    <span key={`gap-${idx}`} className="px-2 text-gray-400">
                                        …
                                    </span>
                                ) : (
                                    <Link
                                        key={entry}
                                        href={hrefFor(activeCategory, activeTag, entry)}
                                        aria-current={entry === page ? "page" : undefined}
                                        className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                                            entry === page
                                                ? "bg-primary text-white"
                                                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                                        }`}
                                    >
                                        {entry}
                                    </Link>
                                ),
                            )}

                            {page < totalPages ? (
                                <Link
                                    href={hrefFor(activeCategory, activeTag, page + 1)}
                                    className="px-4 py-2 rounded-full border border-gray-200 text-xs font-bold uppercase tracking-widest text-gray-700 hover:border-secondary hover:text-secondary transition-colors"
                                >
                                    Older →
                                </Link>
                            ) : (
                                <span className="px-4 py-2 rounded-full border border-gray-100 text-xs font-bold uppercase tracking-widest text-gray-300">
                                    Older →
                                </span>
                            )}
                        </div>
                    </nav>
                )}
            </section>

            {/* CTA */}
            <section className="bg-primary text-white py-20 px-4">
                <div className="max-w-xl mx-auto text-center">
                    <h2 className="font-serif text-3xl mb-4">Join the Community</h2>
                    <p className="text-white/80 mb-8">
                        Practice with our teachers and get class updates and daily inspiration in your batch&apos;s WhatsApp group.
                    </p>
                    <Link
                        href="/trial"
                        className="inline-block px-8 py-3 bg-secondary text-white font-bold uppercase tracking-widest rounded hover:bg-white hover:text-secondary transition-colors"
                    >
                        Book a Free Class
                    </Link>
                </div>
            </section>
        </main>
    );
}
