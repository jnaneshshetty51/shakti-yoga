import { RequestCookies } from 'next/dist/compiled/@edge-runtime/cookies';
import type { AppDatabase } from './d1';
import { fullAdmin, validatedSession } from './session-validation';
import { buildAdminNotifications, getNotificationState, isRead, isDismissed } from './notifications';

const json = (body: unknown, status = 200) => Response.json(body, {
    status, headers: { 'Cache-Control': 'private, no-store' },
});

async function readFeed(signal: AbortSignal, request: Request, db: AppDatabase, secret?: string) {
    const header = request.headers.get('authorization');
    const bearer = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const token = bearer || new RequestCookies(request.headers).get('token')?.value || null;
    const admin = fullAdmin(await validatedSession(token, db, secret));
    if (!admin) return json({ error: 'Forbidden' }, 403);
    signal.throwIfAborted();
    const [items, state] = await Promise.all([
        buildAdminNotifications(db),
        getNotificationState(admin.id, db),
    ]);

    const withRead = items
        .filter((n) => !isDismissed(n, state))
        .map((n) => ({ ...n, read: isRead(n, state) }));
    const unreadCount = withRead.reduce((n, x) => n + (x.read ? 0 : 1), 0);

    return json({ items: withRead, unreadCount, seenAt: state.seenAt });
}

export async function notificationFeed(request: Request, db: AppDatabase, secret?: string) {
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), 8000);
    const signal = AbortSignal.any([request.signal, deadline.signal]);
    let onAbort: () => void = () => {};
    try {
        signal.throwIfAborted();
        const aborted = new Promise<never>((_, reject) => {
            onAbort = () => reject(signal.reason);
            signal.addEventListener('abort', onAbort, { once: true });
        });
        return await Promise.race([readFeed(signal, request, db, secret), aborted]);
    } catch (error) {
        if (signal.aborted) return json({ error: 'Notification request timed out or was canceled' }, 503);
        console.error('Admin notifications GET error:', error);
        return json({ error: 'Could not load notifications' }, 500);
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
    }
}
