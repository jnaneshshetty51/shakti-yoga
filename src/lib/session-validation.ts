import { getDb, type AppDatabase } from './d1';
import { verifyToken, type SessionPayload } from './jwt';

export function fullAdmin(session: SessionPayload | null): SessionPayload | null {
    return session?.role === 'admin' && !session.dept ? session : null;
}

/**
 * The one place that decides whether a still-cryptographically-valid JWT's
 * claimed session is actually still live. Shared by getSession() and
 * /api/auth/me (which can't just delegate wholesale to getSession() — it
 * needs the raw payload/user for its own claims-refresh logic — so it
 * duplicates the *call*, not the *rule*).
 *
 * Two independent revocation levers, both must pass:
 *   - tokenVersion: all-or-nothing (password reset, admin deactivation, "log
 *     out everywhere") — a token predating the `tv` claim skips this.
 *   - Session.revokedAt/expiresAt: single-device logout — a token predating
 *     the `jti` claim (issued before this model existed) skips this and is
 *     judged on tokenVersion alone until it naturally expires.
 */
export async function isSessionValid(
    payload: SessionPayload,
    knownUser?: { tokenVersion: number; active: boolean },
    db: AppDatabase = getDb(),
): Promise<boolean> {
    const jti = typeof payload.jti === 'string' ? payload.jti : null;
    const row = !knownUser || jti ? await db.prepare(`
        SELECT u.active, u.tokenVersion, s.expiresAt, s.revokedAt, s.lastSeenAt
        FROM User u LEFT JOIN Session s ON s.id = ? AND s.userId = u.id
        WHERE u.id = ?
    `).bind(jti, payload.id).first<{
        active: number; tokenVersion: number; expiresAt: string | null;
        revokedAt: string | null; lastSeenAt: string | null;
    }>() : null;
    const user = row ?? knownUser;
    if (!user?.active || (typeof payload.tv === 'number' && payload.tv !== user.tokenVersion)) return false;
    if (jti !== null) {
        if (!row?.expiresAt || row.revokedAt || !(Date.parse(row.expiresAt) >= Date.now())) return false;
        if (row.lastSeenAt && Date.parse(row.lastSeenAt) < Date.now() - 300_000) {
            await db.prepare('UPDATE Session SET lastSeenAt = ? WHERE id = ? AND lastSeenAt = ?')
                .bind(new Date().toISOString().replace('Z', '+00:00'), jti, row.lastSeenAt)
                .run().catch((error) => console.warn('Session activity update failed', error));
        }
    }
    return true;
}

export async function validatedSession(token: string | null, db: AppDatabase, secret?: string): Promise<SessionPayload | null> {
    if (!token) return null;
    const payload = await verifyToken(token, secret);
    if (!payload) return null;

    // A token with neither claim predates both revocation mechanisms —
    // nothing to check, so skip the DB round-trip entirely.
    if (typeof payload.tv !== 'number' && typeof payload.jti !== 'string') {
        return payload;
    }

    if (!(await isSessionValid(payload, undefined, db))) return null;

    return payload;
}

