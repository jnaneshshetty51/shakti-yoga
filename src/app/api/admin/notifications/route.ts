import { notificationFeed } from '@/lib/notification-feed';
import { getDb } from '@/lib/d1';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import {
    markAllNotificationsRead,
    dismissNotification,
} from '@/lib/notifications';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, {
    status, headers: { 'Cache-Control': 'private, no-store' },
});
const forbidden = () => json({ error: 'Forbidden' }, 403);

export function GET(request: Request) {
    return notificationFeed(request, getDb());
}

export async function POST(request: Request) {
    try {
        const admin = await requireAdmin();
        if (!admin) return forbidden();
        const body = (await request.json().catch(() => ({}))) as { action?: string; id?: string };

        if (body.action === 'markAllRead') {
            await markAllNotificationsRead(admin.id);
            return json({ ok: true });
        }

        if (body.action === 'dismiss' && typeof body.id === 'string' && body.id.length <= 128) {
            await dismissNotification(admin.id, body.id);
            return json({ ok: true });
        }

        return json({ error: 'Unknown action' }, 400);
    } catch (error) {
        console.error('Admin notifications POST error:', error);
        return json({ error: 'Could not update notifications' }, 500);
    }
}
