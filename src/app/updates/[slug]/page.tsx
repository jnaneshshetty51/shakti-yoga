import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { renderMarkdown } from "@/lib/markdown";
import { formatUpdateDate } from "@/lib/site-updates";
import Breadcrumbs from "@/components/Breadcrumbs";

export const dynamic = "force-dynamic";

async function getUpdate(slug: string) {
    try {
        return await prisma.siteUpdate.findFirst({ where: { slug, status: "PUBLISHED" } });
    } catch {
        return null;
    }
}

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await props.params;
    const u = await getUpdate(slug);
    if (!u) return { title: "Update not found" };
    return {
        title: u.title,
        description: (u.excerpt || u.body).slice(0, 155),
        alternates: { canonical: `/updates/${u.slug}` },
        openGraph: { title: u.title, ...(u.imageUrl ? { images: [u.imageUrl] } : {}) },
    };
}

export default async function UpdateArticlePage(props: { params: Promise<{ slug: string }> }) {
    const { slug } = await props.params;
    const u = await getUpdate(slug);
    if (!u) notFound();

    return (
        <main className="bg-background">
            <article className="mx-auto max-w-3xl px-4 py-10 sm:px-8 sm:py-14">
                <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Updates", href: "/updates" }, { label: u.title }]} />
                <p className="mt-6 font-sans text-xs uppercase tracking-widest text-secondary">{formatUpdateDate(u.publishedAt)}</p>
                <h1 className="mt-2 font-serif text-3xl sm:text-4xl md:text-5xl leading-tight text-primary">{u.title}</h1>
                {u.excerpt && <p className="mt-4 font-sans text-lg text-text/70">{u.excerpt}</p>}

                {u.videoUrl ? (
                    <div className="mt-8 aspect-video w-full overflow-hidden rounded-2xl bg-black">
                        <video src={u.videoUrl} poster={u.imageUrl ?? undefined} controls playsInline preload="metadata" className="h-full w-full" />
                    </div>
                ) : (
                    u.imageUrl && (
                        <div className="relative mt-8 aspect-[16/9] w-full overflow-hidden rounded-2xl">
                            <Image src={u.imageUrl} alt="" fill className="object-cover" sizes="(min-width: 768px) 768px, 100vw" priority />
                        </div>
                    )
                )}

                <div
                    className="prose prose-lg mt-10 max-w-none prose-headings:font-serif prose-headings:text-primary prose-a:text-secondary"
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(u.body) }}
                />

                <div className="mt-12 border-t border-primary/10 pt-6">
                    <Link href="/updates" className="font-sans text-sm font-bold uppercase tracking-widest text-primary hover:text-secondary">
                        ← All updates
                    </Link>
                </div>
            </article>
        </main>
    );
}
