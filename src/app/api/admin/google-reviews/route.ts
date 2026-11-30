import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireDepartment } from '@/lib/admin-auth';
import { auditAs } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });
const cap = (v: unknown, max: number) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max).trim();

/** GET /api/admin/google-reviews — curated Google Business reviews for the homepage. */
export async function GET() {
    if (!(await requireDepartment('CONTENT'))) return forbidden();
    const reviews = await prisma.googleReview.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] });
    return NextResponse.json({
        reviews: reviews.map((r) => ({
            ...r,
            reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString().slice(0, 10) : '',
            published: r.published ? 'true' : 'false',
        })),
    });
}

/** POST /api/admin/google-reviews — create, or update when `id` is given. */
export async function POST(request: Request) {
    const admin = await requireDepartment('CONTENT');
    if (!admin) return forbidden();
    const body = await request.json().catch(() => ({}));

    const authorName = cap(body.authorName, 120);
    const text = cap(body.text, 3000);
    if (!authorName || !text) return NextResponse.json({ error: 'Reviewer name and review text are required.' }, { status: 400 });

    const rating = Math.min(5, Math.max(1, Math.round(Number(body.rating) || 5)));
    const reviewedRaw = cap(body.reviewedAt, 30);
    const reviewedAt = reviewedRaw && !Number.isNaN(Date.parse(reviewedRaw)) ? new Date(reviewedRaw) : null;
    const photo = cap(body.authorPhoto, 500);
    const data = {
        authorName,
        text,
        rating,
        reviewedAt,
        authorPhoto: photo.startsWith('/') && !photo.startsWith('//') ? photo : null,
        sortOrder: Math.trunc(Number(body.sortOrder) || 0),
        published: body.published === true || body.published === 'true',
    };

    const row = body.id
        ? await prisma.googleReview.update({ where: { id: String(body.id) }, data })
        : await prisma.googleReview.create({ data });
    await auditAs({ id: admin.id, email: admin.email }, request)({
        action: body.id ? 'google_review.update' : 'google_review.create',
        entity: 'GoogleReview',
        entityId: row.id,
        after: { authorName, rating, published: data.published },
    });
    return NextResponse.json({ id: row.id });
}

/** DELETE /api/admin/google-reviews?id=… */
export async function DELETE(request: Request) {
    const admin = await requireDepartment('CONTENT');
    if (!admin) return forbidden();
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    await prisma.googleReview.delete({ where: { id } }).catch(() => null);
    await auditAs({ id: admin.id, email: admin.email }, request)({ action: 'google_review.delete', entity: 'GoogleReview', entityId: id });
    return NextResponse.json({ ok: true });
}
