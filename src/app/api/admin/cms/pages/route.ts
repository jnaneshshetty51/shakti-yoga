import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireDepartment } from '@/lib/admin-auth';
import { auditAs } from '@/lib/audit';
import {
    getAboutPageContent,
    getHomePageContent,
    getCorporatePageContent,
    saveCmsValues,
    cmsValueError,
} from '@/lib/cms';

export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

export async function GET() {
    if (!(await requireDepartment('CONTENT'))) return forbidden();

    const [about, home, corporate] = await Promise.all([
        getAboutPageContent(),
        getHomePageContent(),
        getCorporatePageContent(),
    ]);

    return NextResponse.json({
        pages: {
            about,
            home,
            corporate,
        },
    });
}

export async function POST(request: Request) {
    const admin = await requireDepartment('CONTENT');
    if (!admin) return forbidden();

    const body = await request.json().catch(() => ({}));
    const page = String(body.page || '').toLowerCase();
    const data = body.data;

    if (!page || !data || typeof data !== 'object') {
        return NextResponse.json({ error: 'Invalid page or payload.' }, { status: 400 });
    }

    if (!['about', 'home', 'corporate'].includes(page)) {
        return NextResponse.json({ error: `Unknown page: ${page}` }, { status: 400 });
    }

    // Only accept fields the page actually has, as capped strings, and reject
    // bad media paths / links before anything is written.
    const current = (page === 'about'
        ? await getAboutPageContent()
        : page === 'home'
            ? await getHomePageContent()
            : await getCorporatePageContent()) as unknown as Record<string, string>;
    const clean: Record<string, string> = {};
    for (const [field, raw] of Object.entries(data as Record<string, unknown>)) {
        if (!(field in current)) continue;
        const value = (typeof raw === 'string' ? raw : raw == null ? '' : String(raw)).slice(0, 5000);
        const err = cmsValueError(field, value);
        if (err) return NextResponse.json({ error: err }, { status: 400 });
        clean[field] = value.trim();
    }

    await saveCmsValues(page, clean);

    try {
        revalidatePath('/', 'page');
        revalidatePath('/about', 'page');
        revalidatePath('/corporate', 'page');
        revalidatePath('/everyday-yoga', 'page');
    } catch {
        // Safe no-op outside Next runtime
    }

    const audit = auditAs({ id: admin.id, email: admin.email }, request);
    await audit({
        action: `cms.page.${page}.update`,
        entity: 'CmsPageContent',
        entityId: page,
        after: clean,
    });

    return NextResponse.json({ success: true });
}
