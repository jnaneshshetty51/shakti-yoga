import { NextResponse } from 'next/server';
import { requireDepartment } from '@/lib/admin-auth';
import { rateLimit } from '@/lib/rate-limit';
import { uploadFile, mediaSrc } from '@/lib/storage';
import { validateImageField, MAX_IMAGE_BYTES } from '@/lib/image-upload';
import { bodyTooLarge } from '@/lib/request-size';

const PREFIX: Record<string, string> = {
    blog: 'blog', story: 'stories', content: 'content',
    practice: 'practices', challenge: 'challenges', community: 'community',
};

/** Admin image upload for blog thumbnails / story photos (multipart: kind + file). */
export async function POST(request: Request) {
    const admin = await requireDepartment('CONTENT');
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { allowed, retryAfterSeconds } = await rateLimit(`content-image:${admin.id}`, 40, 60 * 60 * 1000);
    if (!allowed) {
        return NextResponse.json(
            { error: 'Too many uploads. Try again later.' },
            { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
        );
    }

    if (bodyTooLarge(request, MAX_IMAGE_BYTES)) {
        return NextResponse.json({ error: 'Image must be between 1 byte and 5 MB' }, { status: 413 });
    }

    let form: FormData;
    try {
        form = await request.formData();
    } catch {
        return NextResponse.json({ error: 'Invalid form data' }, { status: 400 });
    }

    const kind = String(form.get('kind') ?? 'blog');
    const prefix = PREFIX[kind] ?? 'blog';

    const img = await validateImageField(form.get('file'));
    if (!img.ok) return NextResponse.json({ error: img.error }, { status: img.status });

    try {
        const key = `${prefix}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${img.ext}`;
        const storedKey = await uploadFile(img.file, key, { contentType: img.contentType });
        return NextResponse.json({ url: mediaSrc(storedKey) });
    } catch (error) {
        console.error('Content image upload error:', error);
        return NextResponse.json({ error: 'Could not upload the image. Please try again.' }, { status: 500 });
    }
}
