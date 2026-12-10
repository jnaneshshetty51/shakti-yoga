import { getCloudflareContext } from "@opennextjs/cloudflare";

// Media lives in the R2 bucket bound as MEDIA (wrangler.jsonc). The bucket is
// private: objects are served only through /api/media.
function bucket() {
    return getCloudflareContext().env.MEDIA;
}

// Legacy URLs stored before the move to R2 embed the old MinIO bucket name;
// toStorageKey() strips it.
const BUCKET_NAME = "shakti-yoga-assets";

/**
 * Object-key prefixes the app is allowed to read/write. Every one of these
 * except `therapy` is served by /api/media with NO auth check beyond "is
 * logged in" (see PUBLIC_MEDIA_PREFIXES there) — they're meant to be publicly
 * visible (avatars, blog/story images, community content, ...). `therapy` is
 * the genuinely private exception flagged here since 2026-09-15: it holds
 * TherapyModule attachments (assessment reports, scans, referral letters)
 * that must stay staff-only, so it is deliberately excluded from
 * PUBLIC_MEDIA_PREFIXES and gated to a THERAPIST-department/admin session in
 * that route instead. Any other genuinely private prefix added here must get
 * the same treatment, or it will be served to anyone who knows/guesses the key.
 */
export const MEDIA_PREFIXES = ["avatars", "staff", "blog", "stories", "content", "content-audio", "practices", "challenges", "community", "therapy"] as const;
const KEY_RE = new RegExp(`^(${MEDIA_PREFIXES.join("|")})/[A-Za-z0-9][A-Za-z0-9._-]{0,200}$`);

const ALLOWED_CONTENT_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf",
    "video/mp4",
    "video/quicktime",
]);

/**
 * Validate + normalise a value into a storage object key. Accepts:
 *   - a bare key           "staff/abc.jpg"
 *   - an /api/media path    "/api/media/staff/abc.jpg"
 *   - a legacy full URL     ".../shakti-yoga-assets/staff/abc.jpg?..."
 * Returns the key, or null if it isn't one of ours / is malformed.
 */
export function toStorageKey(value: string | null | undefined): string | null {
    if (!value) return null;
    let key = value.trim();
    const media = key.indexOf("/api/media/");
    if (media !== -1) key = key.slice(media + "/api/media/".length);
    const bucket = key.indexOf(`/${BUCKET_NAME}/`);
    if (bucket !== -1) key = key.slice(bucket + BUCKET_NAME.length + 2);
    key = key.split("?")[0].replace(/^\/+/, "");
    return KEY_RE.test(key) ? key : null;
}

/** The value we store in the DB and put in <img src>. */
export function mediaSrc(key: string): string {
    return `/api/media/${key}`;
}

type R2Range = { offset: number; length?: number } | { suffix: number };

/** Parse a single "bytes=a-b" / "bytes=a-" / "bytes=-n" Range header for R2. */
function r2Range(range: string | null | undefined): R2Range | undefined {
    const m = range?.match(/^bytes=(\d*)-(\d*)$/);
    if (!m || (!m[1] && !m[2])) return undefined;
    if (!m[1]) return { suffix: Number(m[2]) };
    const offset = Number(m[1]);
    return m[2] ? { offset, length: Number(m[2]) - offset + 1 } : { offset };
}

/**
 * Fetch an object's stream + metadata from R2. Pass `range` (the incoming
 * request's Range header) to fetch a byte range instead — needed for video
 * seeking. When a range was honored, `contentRange` and `partial: true` are
 * set so the caller can respond 206 instead of 200.
 */
export async function getObjectStream(key: string, range?: string | null): Promise<{
    body: ReadableStream | null;
    contentType?: string;
    contentLength?: number;
    contentRange?: string;
    partial: boolean;
}> {
    const requested = r2Range(range);
    const obj = await bucket().get(key, requested ? { range: requested } : undefined);
    if (!obj) return { body: null, partial: false };
    const r = obj.range as { offset?: number; length?: number; suffix?: number } | undefined;
    if (!requested || !r) {
        return { body: obj.body, contentType: obj.httpMetadata?.contentType, contentLength: obj.size, partial: false };
    }
    const start = r.suffix != null ? Math.max(0, obj.size - r.suffix) : (r.offset ?? 0);
    const length = r.suffix != null ? obj.size - start : (r.length ?? obj.size - start);
    const end = Math.min(obj.size, start + length) - 1;
    return {
        body: obj.body,
        contentType: obj.httpMetadata?.contentType,
        contentLength: end - start + 1,
        contentRange: `bytes ${start}-${end}/${obj.size}`,
        partial: true,
    };
}

interface UploadOpts {
    contentType: string;
}

/**
 * Store a file under `prefix/` with a random name. Returns the object KEY
 * (wrap with mediaSrc() for an <img src>). Pass a `Buffer` directly when the
 * caller already read one (e.g. to sniff magic bytes) — avoids re-buffering
 * the same (possibly large) upload a second time.
 */
export async function uploadFile(
    file: File | Blob | Uint8Array,
    key: string,
    opts: UploadOpts,
): Promise<string> {
    if (!KEY_RE.test(key)) throw new Error(`Refusing to write key outside an allowed prefix: ${key}`);
    if (!ALLOWED_CONTENT_TYPES.has(opts.contentType)) {
        throw new Error(`Unsupported content type: ${opts.contentType}`);
    }

    try {
        // R2 takes the Blob/File as-is and streams it to the bucket. Reading it
        // into an ArrayBuffer first would hold a second full copy of the upload
        // in an isolate that only has 128MB to begin with.
        await bucket().put(key, file, {
            httpMetadata: {
                contentType: opts.contentType,
                contentDisposition: "inline",
                cacheControl: "public, max-age=31536000, immutable",
            },
        });
        return key;
    } catch (error) {
        console.error("Error uploading file to R2:", error);
        throw new Error("Failed to upload file");
    }
}

export async function deleteFile(keyOrUrl: string): Promise<void> {
    const key = toStorageKey(keyOrUrl);
    if (!key) return;
    try {
        await bucket().delete(key);
    } catch (error) {
        console.error("Error deleting file from R2:", error);
    }
}

/** @deprecated use toStorageKey */
export const keyFromUrl = toStorageKey;
