import { prisma } from '@/lib/prisma';

export interface SiteUpdateCard {
    id: string;
    slug: string;
    title: string;
    excerpt: string;
    imageUrl: string | null;
    hasVideo: boolean;
    publishedAt: Date | null;
}

/** Plain-text teaser from the markdown body when no excerpt was written. */
function teaser(body: string, max = 180): string {
    const text = body
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[#>*_`~-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
}

export async function getPublishedUpdates(take = 3, skip = 0): Promise<SiteUpdateCard[]> {
    try {
        const rows = await prisma.siteUpdate.findMany({
            where: { status: 'PUBLISHED' },
            orderBy: { publishedAt: 'desc' },
            take,
            skip,
        });
        return rows.map((u) => ({
            id: u.id,
            slug: u.slug,
            title: u.title,
            excerpt: u.excerpt || teaser(u.body),
            imageUrl: u.imageUrl,
            hasVideo: Boolean(u.videoUrl),
            publishedAt: u.publishedAt,
        }));
    } catch {
        return [];
    }
}

export function formatUpdateDate(d: Date | null): string {
    return d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}
