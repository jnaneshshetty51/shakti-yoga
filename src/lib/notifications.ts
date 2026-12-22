import { getDb } from './d1';
const DAY = 86_400_000;

/**
 * Admin notification centre (the top-bar bell).
 *
 * Notifications are *derived* from live data — the same operational signals the
 * dashboard's "Needs attention" panel shows, plus the recent audit trail. There
 * is no notifications table: each alert has a stable `id` and an `at` timestamp
 * taken from the newest underlying record, so an alert re-surfaces as unread
 * whenever something new lands under it.
 *
 * Per-admin read state (last "mark all read" time + individually dismissed ids)
 * lives in the generic `Setting` KV store under `notif_state:<userId>` — no
 * migration required.
 */

export type NotificationSeverity = 'high' | 'medium' | 'low';

export interface AdminNotification {
    id: string;
    kind: 'alert' | 'info';
    severity: NotificationSeverity;
    title: string;
    body?: string;
    href: string;
    at: string; // ISO
}

export interface NotificationState {
    /** Last "mark all read" — anything with `at` on or before this reads as seen. */
    seenAt: string | null;
    /** id -> ISO time it was individually dismissed. An alert re-surfaces when its
     *  underlying `at` moves past the dismissal (e.g. a newer pending booking). */
    dismissed: Record<string, string>;
}

const STATE_KEY = (userId: string) => `notif_state:${userId}`;
const MAX_DISMISSED = 300;

export function isNotifStateKey(key: string): boolean {
    return key.startsWith('notif_state:');
}

export async function getNotificationState(userId: string, db = getDb()): Promise<NotificationState> {
    const row = await db.prepare('SELECT value FROM Setting WHERE key = ?').bind(STATE_KEY(userId)).first<string>('value');
    return parseState(row);
}

function parseState(value: string | null): NotificationState {
    if (!value) return { seenAt: null, dismissed: {} };
    try {
        const parsed = JSON.parse(value) as Partial<NotificationState>;
        const dismissed: Record<string, string> = {};
        if (parsed.dismissed && typeof parsed.dismissed === 'object' && !Array.isArray(parsed.dismissed)) {
            for (const [k, v] of Object.entries(parsed.dismissed)) {
                if (typeof v === 'string') dismissed[k] = v;
            }
        }
        return {
            seenAt: typeof parsed.seenAt === 'string' ? parsed.seenAt : null,
            dismissed,
        };
    } catch {
        return { seenAt: null, dismissed: {} };
    }
}

async function updateState(userId: string, timestamp: string, id?: string): Promise<void> {
    const db = getDb();
    const key = STATE_KEY(userId);
    // Compare-and-swap keeps a dismissal from undoing another tab's mark-all-read.
    for (let attempt = 0; attempt < 4; attempt++) {
        const previous = await db.prepare('SELECT value FROM Setting WHERE key = ?').bind(key).first<string>('value');
        const state = parseState(previous);
        if (id === undefined) {
            if (!state.seenAt || state.seenAt < timestamp) state.seenAt = timestamp;
        } else {
            const entries = { ...state.dismissed, [id]: timestamp };
            state.dismissed = Object.fromEntries(Object.entries(entries).sort((a, b) => b[1].localeCompare(a[1])).slice(0, MAX_DISMISSED));
        }
        const result = await db.prepare(`
            INSERT INTO Setting(key, value, updatedAt) VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
            WHERE Setting.value = ?
        `).bind(key, JSON.stringify(state), timestamp, previous).run();
        if (result.meta.changes) return;
    }
    throw new Error('Concurrent notification state updates');
}

export function markAllNotificationsRead(userId: string, at = new Date()) {
    return updateState(userId, at.toISOString());
}

export function dismissNotification(userId: string, id: string, at = new Date()) {
    return updateState(userId, at.toISOString(), id);
}

/** True when an item should render as already-read. Works for any feed item that
 *  carries a stable `id` and an ISO `at` (admin notifications, member activity). */
export function isRead(item: { id: string; at: string }, state: NotificationState): boolean {
    const dismissedAt = state.dismissed[item.id];
    if (dismissedAt && item.at <= dismissedAt) return true;
    if (state.seenAt && item.at <= state.seenAt) return true;
    return false;
}

/** Items explicitly dismissed and not since re-surfaced — filtered out of the
 *  panel entirely (as opposed to just shown greyed-out). */
export function isDismissed(item: { id: string; at: string }, state: NotificationState): boolean {
    const dismissedAt = state.dismissed[item.id];
    return Boolean(dismissedAt && item.at <= dismissedAt);
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const iso = (date: string | null) => new Date(date ?? 0).toISOString();

const AUDIT_ACTION_LABEL: Record<string, string> = {
    'settings.update': 'Platform settings updated',
    'user.role.change': 'A user role was changed',
    'user.delete': 'A user was deleted',
    'subscription.update': 'A subscription was changed',
    'subscription.delete': 'A subscription record was deleted',
    'booking.update': 'A booking was updated',
    'booking.delete': 'A booking was deleted',
    'class.instance.cancel': 'A class was cancelled',
    'class.batch.update': 'A class batch was changed',
    'credits.adjust': 'Session credits were adjusted',
    'meet.link.set': 'A Meet link was set',
};

function auditLabel(action: string): string {
    return AUDIT_ACTION_LABEL[action] ?? action.replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Return one summary row per signal, regardless of backlog size. */
export async function buildAdminNotifications(db = getDb(), now = new Date()): Promise<AdminNotification[]> {
    const timestamp = (ms: number) => new Date(ms).toISOString().replace('Z', '+00:00');
    const operations = db.prepare(`
        SELECT count(*) AS total, max(createdAt) AS at FROM Booking WHERE status = 'PENDING'
        UNION ALL SELECT count(*), max(createdAt) FROM Booking
            WHERE status IN ('PENDING','CONFIRMED') AND date > ?1 AND meetingLink IS NULL
        UNION ALL SELECT count(*), max(createdAt) FROM ContactMessage WHERE handled = 0
        UNION ALL SELECT count(*), max(createdAt) FROM Lead WHERE status = 'NEW'
        UNION ALL SELECT count(*), min(renewalDate) FROM Subscription
            WHERE status IN ('ACTIVE','TRIAL') AND renewalDate > ?1 AND renewalDate < ?2
    `).bind(timestamp(+now), timestamp(+now + 7 * DAY));
    const otherAlerts = db.prepare(`
        SELECT count(*) AS total, max(createdAt) AS at FROM Payment WHERE status = 'FAILED' AND createdAt >= ?
        UNION ALL SELECT count(*), max(updatedAt) FROM User WHERE role = 'MEMBER_THERAPY' AND credits = 0
        UNION ALL SELECT count(*), max(createdAt) FROM Story WHERE status = 'DRAFT'
        UNION ALL SELECT count(*), max(createdAt) FROM Content WHERE type = 'ARTICLE' AND status = 'DRAFT'
    `).bind(timestamp(+now - 7 * DAY));
    const promoAlerts = db.prepare(`
        SELECT count(*) AS total, min(expiresAt) AS at FROM PromoCampaign
            WHERE status = 'ACTIVE' AND expiresAt > ?1 AND expiresAt <= ?2 AND expiresAt IS NOT NULL
        UNION ALL SELECT count(*), max(updatedAt) FROM PromoCampaign
            WHERE status IN ('ACTIVE','SCHEDULED') AND (
                (usageLimit IS NOT NULL AND redeemedCount >= usageLimit)
                OR (budgetMinor IS NOT NULL AND discountSpentMinor >= budgetMinor))
        UNION ALL SELECT count(*), max(updatedAt) FROM PromoCampaign
            WHERE status = 'ACTIVE' AND budgetMinor IS NOT NULL AND discountSpentMinor < budgetMinor
              AND discountSpentMinor >= budgetMinor * 0.8
    `).bind(timestamp(+now), timestamp(+now + 7 * DAY));
    const promoAbuse = db.prepare(`
        SELECT count(*) AS total, max(createdAt) AS at FROM AuditLog
            WHERE action = 'promo.quote_throttled' AND createdAt >= ?
    `).bind(timestamp(+now - DAY));
    const [operationalRows, otherRows, promoRows, abuseRow, audits] = await db.batch([
        operations, otherAlerts, promoAlerts, promoAbuse,
        db.prepare('SELECT id, action, entity, actorEmail, createdAt FROM AuditLog ORDER BY createdAt DESC LIMIT 15'),
    ]);
    const [pendingBookings, noLinkBookings, unhandledMsgs, newLeads, expiringSubs, failedPayments,
        therapyNoCredits, storyDrafts, blogDrafts] = [...operationalRows.results, ...otherRows.results] as { total: number; at: string | null }[];
    const [promoExpiring, promoDrained, promoBudgetWarn] = promoRows.results as { total: number; at: string | null }[];
    const [throttledQuotes] = abuseRow.results as { total: number; at: string | null }[];
    const recentAudits = audits.results as { id: string; action: string; entity: string; actorEmail: string | null; createdAt: string }[];
    const out: AdminNotification[] = [];

    if (pendingBookings.total) {
        out.push({
            id: 'alert:pending-bookings',
            kind: 'alert',
            severity: 'high',
            title: `${plural(pendingBookings.total, 'booking')} awaiting confirmation`,
            body: 'Confirm or reschedule so the member gets their Meet link.',
            href: '/admin/bookings',
            at: iso(pendingBookings.at),
        });
    }

    if (noLinkBookings.total) {
        out.push({
            id: 'alert:bookings-no-link',
            kind: 'alert',
            severity: 'high',
            title: `${plural(noLinkBookings.total, 'upcoming session')} with no Meet link`,
            body: 'Add a Google Meet link before the session starts.',
            href: '/admin/bookings',
            at: iso(noLinkBookings.at),
        });
    }

    if (unhandledMsgs.total) {
        out.push({
            id: 'alert:unhandled-messages',
            kind: 'alert',
            severity: 'medium',
            title: `${plural(unhandledMsgs.total, 'unread message')}`,
            body: 'Contact-form enquiries waiting for a reply.',
            href: '/admin/messages',
            at: iso(unhandledMsgs.at),
        });
    }

    if (newLeads.total) {
        out.push({
            id: 'alert:new-leads',
            kind: 'alert',
            severity: 'medium',
            title: `${plural(newLeads.total, 'new lead')} to follow up`,
            href: '/admin/leads',
            at: iso(newLeads.at),
        });
    }

    if (expiringSubs.total) {
        out.push({
            id: 'alert:expiring-subs',
            kind: 'alert',
            severity: 'medium',
            title: `${plural(expiringSubs.total, 'subscription')} expiring within 7 days`,
            body: 'Reach out about renewal before access lapses.',
            href: '/admin/subscriptions',
            at: iso(expiringSubs.at),
        });
    }

    if (failedPayments.total) {
        out.push({
            id: 'alert:failed-payments',
            kind: 'alert',
            severity: 'high',
            title: `${plural(failedPayments.total, 'failed payment')} in the last week`,
            href: '/admin/payments?status=FAILED',
            at: iso(failedPayments.at),
        });
    }

    if (therapyNoCredits.total) {
        out.push({
            id: 'alert:therapy-no-credits',
            kind: 'alert',
            severity: 'low',
            title: `${plural(therapyNoCredits.total, 'therapy member')} with no session credits`,
            href: '/admin/members',
            at: iso(therapyNoCredits.at),
        });
    }

    if (promoExpiring.total) {
        out.push({
            id: 'alert:promo-expiring',
            kind: 'alert',
            severity: 'medium',
            title: `${plural(promoExpiring.total, 'promo code')} expiring within 7 days`,
            body: 'Extend the campaign or let members know before the code stops working at checkout.',
            href: '/admin/promo',
            at: iso(promoExpiring.at),
        });
    }

    if (promoDrained.total) {
        out.push({
            id: 'alert:promo-drained',
            kind: 'alert',
            severity: 'medium',
            title: `${plural(promoDrained.total, 'live promo code')} at its usage or budget cap`,
            body: 'Still advertised but no longer redeemable — archive it or raise the limit.',
            href: '/admin/promo',
            at: iso(promoDrained.at),
        });
    }

    if (promoBudgetWarn.total) {
        out.push({
            id: 'alert:promo-budget-warn',
            kind: 'alert',
            severity: 'low',
            title: `${plural(promoBudgetWarn.total, 'promo code')} past 80% of its budget`,
            href: '/admin/promo',
            at: iso(promoBudgetWarn.at),
        });
    }

    if (throttledQuotes.total) {
        out.push({
            id: 'alert:promo-throttled',
            kind: 'alert',
            severity: 'high',
            title: `${plural(throttledQuotes.total, 'blocked promo-code guess')} in the last day`,
            body: 'Someone is trying codes faster than a customer types them. Rate limits stopped it.',
            href: '/admin/audit',
            at: iso(throttledQuotes.at),
        });
    }

    const draftCount = storyDrafts.total + blogDrafts.total;
    if (draftCount) {
        const newest = Math.max(Date.parse(iso(storyDrafts.at)), Date.parse(iso(blogDrafts.at)));
        out.push({
            id: 'alert:content-drafts',
            kind: 'alert',
            severity: 'low',
            title: `${plural(draftCount, 'content draft')} awaiting review`,
            href: '/admin/content',
            at: new Date(newest).toISOString(),
        });
    }

    for (const a of recentAudits) {
        out.push({
            id: `audit:${a.id}`,
            kind: 'info',
            severity: 'low',
            title: auditLabel(a.action),
            body: [a.actorEmail, a.entity].filter(Boolean).join(' · ') || undefined,
            href: '/admin/audit',
            at: iso(a.createdAt),
        });
    }

    return out.sort((x, y) => y.at.localeCompare(x.at));
}
