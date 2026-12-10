import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireDepartment } from '@/lib/admin-auth';
import { auditAs } from '@/lib/audit';
import { ContentStatus } from '@/generated/prisma/client';

export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });
const cap = (v: unknown, max: number) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max).trim();
/** Uploaded media only (served by /api/media) or a bundled /public path. */
const mediaPath = (v: unknown) => {
    const s = cap(v, 500);
    return s && s.startsWith('/') && !s.startsWith('//') ? s : null;
};
const toStatus = (v: unknown): ContentStatus => {
    const s = String(v || '').toUpperCase();
    return s === 'PUBLISHED' || s === 'ARCHIVED' ? (s as ContentStatus) : ContentStatus.DRAFT;
};

function slugify(title: string): string {
    return (
        title
            .toLowerCase()
            .normalize('NFKD')
            .replace(/[^\w\s-]/g, '')
            .trim()
            .replace(/[\s_-]+/g, '-')
            .slice(0, 80)
            .replace(/^-|-$/g, '') || 'update'
    );
}

async function uniqueSlug(base: string, excludeId?: string): Promise<string> {
    let slug = base;
    for (let i = 2; i < 50; i++) {
        const hit = await prisma.siteUpdate.findUnique({ where: { slug }, select: { id: true } });
        if (!hit || hit.id === excludeId) return slug;
        slug = `${base}-${i}`;
    }
    return `${base}-${Date.now()}`;
}

/** GET /api/admin/updates — every "Recent updates" article, newest first. */
export async function GET() {
    if (!(await requireDepartment('CONTENT'))) return forbidden();
    const updates = await prisma.siteUpdate.findMany({ orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }] });
    return NextResponse.json({ updates });
}

/** POST /api/admin/updates — create, or update when `id` is given. */
export async function POST(request: Request) {
    const admin = await requireDepartment('CONTENT');
    if (!admin) return forbidden();
    const body = await request.json().catch(() => ({}));

    const title = cap(body.title, 160);
    const text = cap(body.body, 20000);
    if (!title || !text) return NextResponse.json({ error: 'Title and article text are required.' }, { status: 400 });

    const id = body.id ? String(body.id) : undefined;
    const existing = id ? await prisma.siteUpdate.findUnique({ where: { id } }) : null;
    if (id && !existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const status = toStatus(body.status);
    const data = {
        title,
        body: text,
        excerpt: cap(body.excerpt, 300) || null,
        imageUrl: mediaPath(body.imageUrl),
        videoUrl: mediaPath(body.videoUrl),
        status,
        // First publish stamps the date; re-saving keeps it stable.
        publishedAt: status === ContentStatus.PUBLISHED ? existing?.publishedAt ?? new Date() : existing?.publishedAt ?? null,
    };

    const row = existing
        ? await prisma.siteUpdate.update({ where: { id: existing.id }, data })
        : await prisma.siteUpdate.create({
              data: { ...data, slug: await uniqueSlug(slugify(title)), createdById: admin.id },
          });

    await auditAs({ id: admin.id, email: admin.email }, request)({
        action: existing ? 'site_update.update' : 'site_update.create',
        entity: 'SiteUpdate',
        entityId: row.id,
        after: { title, status },
    });
    return NextResponse.json({ id: row.id, slug: row.slug });
}

/** DELETE /api/admin/updates?id=… */
export async function DELETE(request: Request) {
    const admin = await requireDepartment('CONTENT');
    if (!admin) return forbidden();
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    await prisma.siteUpdate.delete({ where: { id } }).catch(() => null);
    await auditAs({ id: admin.id, email: admin.email }, request)({ action: 'site_update.delete', entity: 'SiteUpdate', entityId: id });
    return NextResponse.json({ ok: true });
}
