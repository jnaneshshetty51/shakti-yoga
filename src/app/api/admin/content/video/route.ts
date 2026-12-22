import { NextResponse } from 'next/server';
import { requireDepartment } from '@/lib/admin-auth';
import { rateLimit } from '@/lib/rate-limit';
import { uploadFile, mediaSrc } from '@/lib/storage';
import { validateVideoField, MAX_VIDEO_BYTES } from '@/lib/video-upload';
import { bodyTooLarge } from '@/lib/request-size';

/** Admin video upload for self-hosted Content clips — VIDEO / SHORT_PRACTICE / TAKE_A_MOMENT / FOUNDER_MESSAGE (multipart: file). */
export async function POST(request: Request) {
    const admin = await requireDepartment('CONTENT');
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { allowed, retryAfterSeconds } = await rateLimit(`content-video:${admin.id}`, 10, 60 * 60 * 1000);
    if (!allowed) {
        return NextResponse.json(
            { error: 'Too many uploads. Try again later.' },
            { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
        );
    }

    if (bodyTooLarge(request, MAX_VIDEO_BYTES)) {
        return NextResponse.json({ error: 'Video must be between 1 byte and 50 MB' }, { status: 413 });
    }

    let form: FormData;
    try {
        form = await request.formData();
    } catch {
        return NextResponse.json({ error: 'Invalid form data' }, { status: 400 });
    }

    const video = await validateVideoField(form.get('file'));
    if (!video.ok) return NextResponse.json({ error: video.error }, { status: video.status });

    try {
        const rawKind = form.get('kind');
        const folder = rawKind === 'story' ? 'stories' : 'content';
        const key = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${video.ext}`;
        const storedKey = await uploadFile(video.file, key, { contentType: video.contentType });
        return NextResponse.json({ url: mediaSrc(storedKey) });
    } catch (error) {
        console.error('Content video upload error:', error);
        return NextResponse.json({ error: 'Could not upload the video. Please try again.' }, { status: 500 });
    }
}
