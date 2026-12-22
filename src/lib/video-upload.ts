/** Shared video-upload validation: don't trust the client's Content-Type. */

/**
 * 50 MB. The multipart body is buffered in memory before the route sees it, so
 * this is as large as an upload can be while leaving headroom under the 128MB
 * isolate ceiling. Longer clips need a direct-to-R2 upload path (not built yet).
 */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const EXT: Record<string, string> = {
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
};

/**
 * Sniff whether a buffer looks like an ISO-BMFF video container (MP4/MOV —
 * both use the same `ftyp` box near the start of the file). Magic bytes alone
 * can't reliably tell MP4 from MOV apart, so this only confirms "is a video
 * container", not which one — the declared `file.type` still decides the
 * extension/content-type.
 */
export function looksLikeIsoBmffVideo(buf: Buffer): boolean {
    return buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp';
}

interface Validated {
    ok: true;
    file: File;
    contentType: 'video/mp4' | 'video/quicktime';
    ext: string;
}
interface Invalid {
    ok: false;
    status: number;
    error: string;
}

/** Validate an already-extracted form field as an MP4/MOV video. */
export async function validateVideoField(value: FormDataEntryValue | null): Promise<Validated | Invalid> {
    const file = value;
    if (!(file instanceof File)) {
        return { ok: false, status: 400, error: 'No video uploaded' };
    }
    if (file.size === 0 || file.size > MAX_VIDEO_BYTES) {
        return { ok: false, status: 400, error: 'Video must be between 1 byte and 50 MB' };
    }
    if (!(file.type in EXT)) {
        return { ok: false, status: 400, error: 'Use an MP4 or MOV video' };
    }
    // Only the first bytes are needed for the container check; reading the whole
    // file would double the memory a 50MB upload occupies in the isolate.
    const head = Buffer.from(await file.slice(0, 16).arrayBuffer());
    if (!looksLikeIsoBmffVideo(head)) {
        return { ok: false, status: 400, error: 'File contents do not match an MP4 or MOV video' };
    }
    const contentType = file.type as 'video/mp4' | 'video/quicktime';
    return { ok: true, file, contentType, ext: EXT[contentType] };
}
