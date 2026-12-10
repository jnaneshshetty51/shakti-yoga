/**
 * `request.formData()` buffers the whole multipart body in memory before the
 * route sees a single field, so an oversized upload has to be refused on the
 * declared Content-Length — by the time the body is parsed it is already too
 * late for an isolate that only has 128MB.
 */
export function bodyTooLarge(request: Request, maxBytes: number): boolean {
    const declared = Number(request.headers.get('content-length'));
    // 1MB of slack for the multipart envelope around the file itself.
    return Number.isFinite(declared) && declared > maxBytes + 1024 * 1024;
}
