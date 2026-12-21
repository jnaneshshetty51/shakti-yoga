import { getDb } from '@/lib/d1';
import { CATEGORY_LABEL } from '@/lib/content';
import type { ContentCategory } from '@/generated/prisma/client';

export const JOURNAL_PAGE_SIZE = 12;

export interface JournalCard {
    id: string;
    slug: string | null;
    title: string;
    excerpt: string | null;
    imageUrl: string | null;
    category: ContentCategory;
    author: string;
    publishedAt: Date | null;
    createdAt: Date;
    readMinutes: number;
}

export interface JournalListingParams {
    category?: string | null;
    tag?: string | null;
    page?: number | string | null;
    pageSize?: number;
    now?: Date;
}

export interface JournalListingResult {
    posts: JournalCard[];
    categories: ContentCategory[];
    activeCategory: ContentCategory | null;
    activeTag: string | null;
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
}

const PUBLIC_ARTICLE_WHERE = `
    c.type = 'ARTICLE'
    AND c.status = 'PUBLISHED'
    AND c.access = 'PUBLIC'
    AND (c.publishedAt IS NULL OR julianday(c.publishedAt) <= julianday(?1))
    AND (c.scheduledAt IS NULL OR julianday(c.scheduledAt) <= julianday(?1))
    AND (c.expiresAt IS NULL OR julianday(c.expiresAt) > julianday(?1))
`;

/** Parse a raw `?category=` string to a valid ContentCategory enum value, or null. */
export function parseJournalCategory(raw?: string | null): ContentCategory | null {
    const upper = raw?.trim().toUpperCase();
    return upper && upper in CATEGORY_LABEL ? (upper as ContentCategory) : null;
}

/** Normalize a `?tag=` query parameter (strips leading `#`, trims whitespace). */
export function parseJournalTag(raw?: string | null): string | null {
    const clean = raw?.trim().replace(/^#/, '');
    return clean ? clean : null;
}

export function parseJournalPage(raw?: number | string | null): number {
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(n) || n < 1) return 1;
    return Math.floor(n);
}

/**
 * Build canonical Journal SQL query + bound parameters. Never selects `c.body`:
 * returns only card metadata + stored `readMinutes`, applies tag/category
 * filters BEFORE LIMIT/OFFSET, and breaks ties deterministically by `c.id DESC`.
 */
export function buildJournalQuerySpec(params: {
    nowIso: string;
    category: ContentCategory | null;
    tag: string | null;
    limit: number;
    offset: number;
}) {
    const conditions: string[] = [PUBLIC_ARTICLE_WHERE.trim()];
    const filterBindings: (string | number)[] = [params.nowIso];

    if (params.category) {
        filterBindings.push(params.category);
        conditions.push(`c.category = ?${filterBindings.length}`);
    }
    if (params.tag) {
        filterBindings.push(params.tag);
        conditions.push(
            `json_valid(c.tags) = 1 AND EXISTS (SELECT 1 FROM json_each(c.tags) jt WHERE LOWER(jt.value) = LOWER(?${filterBindings.length}))`,
        );
    }

    const whereClause = conditions.join(' AND ');
    const countSql = `SELECT COUNT(*) AS total FROM Content c WHERE ${whereClause}`;

    const listBindings = [...filterBindings, params.limit, params.offset];
    const limitIdx = filterBindings.length + 1;
    const offsetIdx = filterBindings.length + 2;
    const listSql = `
        SELECT
            c.id,
            c.slug,
            c.title,
            c.excerpt,
            c.imageUrl,
            c.category,
            c.author,
            c.publishedAt,
            c.createdAt,
            COALESCE(c.readMinutes, 1) AS readMinutes
        FROM Content c
        WHERE ${whereClause}
        ORDER BY COALESCE(c.publishedAt, c.createdAt) DESC, c.createdAt DESC, c.id DESC
        LIMIT ?${limitIdx} OFFSET ?${offsetIdx}
    `.trim();

    const categoriesSql = `
        SELECT DISTINCT c.category
        FROM Content c
        WHERE ${PUBLIC_ARTICLE_WHERE.trim()}
        ORDER BY c.category ASC
    `.trim();

    return { countSql, filterBindings, listSql, listBindings, categoriesSql };
}

export async function queryJournalListing(input: JournalListingParams = {}): Promise<JournalListingResult> {
    const activeCategory = parseJournalCategory(input.category);
    const activeTag = parseJournalTag(input.tag);
    const pageSize = input.pageSize ?? JOURNAL_PAGE_SIZE;
    const requestedPage = parseJournalPage(input.page);
    const nowIso = (input.now ?? new Date()).toISOString();

    const spec = buildJournalQuerySpec({
        nowIso,
        category: activeCategory,
        tag: activeTag,
        limit: pageSize,
        offset: (requestedPage - 1) * pageSize,
    });

    const db = getDb();
    const [countRow, listRes, catRes] = await db.batch([
        db.prepare(spec.countSql).bind(...spec.filterBindings),
        db.prepare(spec.listSql).bind(...spec.listBindings),
        db.prepare(spec.categoriesSql).bind(nowIso),
    ]);

    const totalCount = Number((countRow.results[0] as { total?: number } | undefined)?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    const posts: JournalCard[] = (listRes.results as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        slug: row.slug != null ? String(row.slug) : null,
        title: String(row.title),
        excerpt: row.excerpt != null ? String(row.excerpt) : null,
        imageUrl: row.imageUrl != null ? String(row.imageUrl) : null,
        category: row.category as ContentCategory,
        author: String(row.author ?? 'Shakti Yoga'),
        publishedAt: row.publishedAt ? new Date(String(row.publishedAt)) : null,
        createdAt: new Date(String(row.createdAt)),
        readMinutes: Math.max(1, Number(row.readMinutes ?? 1)),
    }));

    const categories = (catRes.results as { category: ContentCategory }[]).map((r) => r.category);

    return {
        posts,
        categories,
        activeCategory,
        activeTag,
        page: requestedPage,
        pageSize,
        totalCount,
        totalPages,
    };
}
