import type { MetadataRoute } from 'next';
import { prisma } from '@/lib/prisma';
import { SITE_URL } from '@/lib/site';

export const dynamic = "force-dynamic"; // D1 is request-only

const STATIC_PATHS: { path: string; priority: number; changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'] }[] = [
    { path: '', priority: 1, changeFrequency: 'weekly' },
    { path: '/about', priority: 0.6, changeFrequency: 'monthly' },
    { path: '/programs', priority: 0.8, changeFrequency: 'monthly' },
    { path: '/everyday-yoga', priority: 0.9, changeFrequency: 'monthly' },
    { path: '/yoga-therapy', priority: 0.9, changeFrequency: 'monthly' },
    { path: '/yoga-therapy/start', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/trial', priority: 0.8, changeFrequency: 'monthly' },
    { path: '/parivarthan', priority: 0.7, changeFrequency: 'weekly' },
    { path: '/blog', priority: 0.7, changeFrequency: 'weekly' },
    { path: '/teachers', priority: 0.6, changeFrequency: 'monthly' },
    { path: '/updates', priority: 0.6, changeFrequency: 'weekly' },
    { path: '/retreats', priority: 0.6, changeFrequency: 'weekly' },
    { path: '/retreats/rishikesh-yoga-retreat', priority: 0.9, changeFrequency: 'weekly' },
    { path: '/corporate', priority: 0.5, changeFrequency: 'monthly' },
    { path: '/contact', priority: 0.5, changeFrequency: 'yearly' },
    { path: '/privacy', priority: 0.2, changeFrequency: 'yearly' },
    { path: '/terms', priority: 0.2, changeFrequency: 'yearly' },
    { path: '/refund-policy', priority: 0.2, changeFrequency: 'yearly' },
    { path: '/disclaimer', priority: 0.2, changeFrequency: 'yearly' },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const base: MetadataRoute.Sitemap = STATIC_PATHS.map((p) => ({
        url: `${SITE_URL}${p.path}`,
        // No reliable last-modified date for these code-managed pages.
        changeFrequency: p.changeFrequency,
        priority: p.priority,
    }));

    try {
        const posts = await prisma.content.findMany({
            where: { type: 'ARTICLE', status: 'PUBLISHED', access: 'PUBLIC', slug: { not: null } },
            select: { slug: true, updatedAt: true, publishedAt: true },
        });
        for (const post of posts) {
            base.push({
                url: `${SITE_URL}/blog/${post.slug}`,
                lastModified: post.updatedAt ?? post.publishedAt ?? undefined,
                changeFrequency: 'monthly',
                priority: 0.5,
            });
        }
        const updates = await prisma.siteUpdate.findMany({
            where: { status: 'PUBLISHED' },
            select: { slug: true, updatedAt: true },
        });
        for (const u of updates) {
            base.push({ url: `${SITE_URL}/updates/${u.slug}`, lastModified: u.updatedAt, changeFrequency: 'monthly', priority: 0.5 });
        }
    } catch {
        // DB unavailable — return the static URLs; the next request can try again.
    }

    return base;
}
