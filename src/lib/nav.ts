/**
 * Accept only a same-origin absolute path like "/dashboard/x?tab=1" — never
 * "//evil.com", "https://…", or a bare word. Used for post-auth redirects so a
 * crafted `?from=` can't bounce the user off-site.
 */
export function safeInternalPath(value: string | null | undefined): string | null {
    if (!value) return null;
    if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
    return value;
}

/** Read the post-auth destination from the current URL's `?from=` (or legacy `?redirect=`). */
export function redirectTargetFromLocation(): string | null {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return safeInternalPath(params.get('from') ?? params.get('redirect'));
}

const INTENT_KEY = 'sy_return_to';
const INTENT_TTL_MS = 30 * 60 * 1000;

/**
 * Remember where a signed-out visitor was heading (a checkout, a trial form) so
 * signing in from anywhere — the nav bar, a refreshed tab — still returns them
 * there instead of dropping them on the dashboard.
 */
export function stashReturnIntent(path: string): void {
    if (typeof window === 'undefined') return;
    try {
        window.sessionStorage.setItem(INTENT_KEY, JSON.stringify({ path, at: Date.now() }));
    } catch {
        /* private mode / quota — the ?from= link still works on its own */
    }
}

/** Read and clear the stashed destination. Stale entries are ignored. */
export function takeReturnIntent(): string | null {
    if (typeof window === 'undefined') return null;
    let raw: string | null = null;
    try {
        raw = window.sessionStorage.getItem(INTENT_KEY);
        if (raw) window.sessionStorage.removeItem(INTENT_KEY);
    } catch {
        return null;
    }
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as { path?: unknown; at?: unknown };
        if (typeof parsed.at !== 'number' || Date.now() - parsed.at > INTENT_TTL_MS) return null;
        return safeInternalPath(typeof parsed.path === 'string' ? parsed.path : null);
    } catch {
        return null;
    }
}
