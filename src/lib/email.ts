import { getCloudflareContext } from '@opennextjs/cloudflare';

/**
 * Transactional email via Resend (https://resend.com).
 *
 * Env:
 *   RESEND_API_KEY   - required to actually send; unset = calls are no-ops (logged).
 *   EMAIL_FROM       - "Shakti Yoga Kendra <hello@shaktiyoga.in>". The domain MUST be verified in
 *                      Resend (Domains → Add → DNS records), otherwise Resend only delivers to the
 *                      account owner — members, leads and form senders never get their email.
 *   ADMIN_EMAIL      - where form submissions / ops notifications go
 *                      (default shaktiyogakendra@gmail.com).
 */

const SANDBOX_FROM = 'Shakti Yoga Kendra <onboarding@resend.dev>';
export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'shaktiyogakendra@gmail.com').trim();

function readEnvVar(name: 'RESEND_API_KEY' | 'EMAIL_FROM' | 'ADMIN_EMAIL'): string | undefined {
    const fromProcess = process.env[name]?.trim();
    if (fromProcess) return fromProcess;
    try {
        const { env } = getCloudflareContext();
        const val = (env as unknown as Record<string, unknown>)[name];
        if (typeof val === 'string' && val.trim()) return val.trim();
    } catch {
        // Outside OpenNext / Cloudflare request context (e.g. local CLI scripts)
    }
    return undefined;
}

function resendApiKey(): string | undefined {
    return readEnvVar('RESEND_API_KEY');
}

function fromAddress(): string {
    return readEnvVar('EMAIL_FROM') || SANDBOX_FROM;
}

function adminEmail(): string {
    return readEnvVar('ADMIN_EMAIL') || 'shaktiyogakendra@gmail.com';
}

export function isEmailConfigured(): boolean {
    return Boolean(resendApiKey());
}

interface SendArgs {
    to: string | string[];
    subject: string;
    html: string;
    replyTo?: string;
}

export function sendEmail({ to, subject, html, replyTo }: SendArgs): Promise<boolean> {
    const task = (async (): Promise<boolean> => {
        const apiKey = resendApiKey();
        if (!apiKey) {
            console.warn(`[email] skipped (RESEND_API_KEY unset): "${subject}" -> ${Array.isArray(to) ? to.join(', ') : to}`);
            return false;
        }
        const from = fromAddress();
        if (process.env.NODE_ENV === 'production' && /@resend\.dev>?$/i.test(from)) {
            console.error(
                '[email] EMAIL_FROM is Resend\'s sandbox sender — Resend will only deliver to the Resend account ' +
                'owner, so members and form senders receive nothing. Verify shaktiyoga.in in Resend and set ' +
                'EMAIL_FROM="Shakti Yoga Kendra <hello@shaktiyoga.in>".',
            );
        }
        try {
            const res = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                signal: AbortSignal.timeout(10_000),
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from,
                    to: Array.isArray(to) ? to : [to],
                    subject,
                    html,
                    // Replies to any member-facing email land in the admin inbox
                    // unless the caller routes them elsewhere (e.g. to a form sender).
                    reply_to: replyTo || adminEmail(),
                }),
            });
            if (!res.ok) {
                console.error('[email] Resend error', res.status, await res.text());
                return false;
            }
            return true;
        } catch (error) {
            console.error('[email] send failed', error);
            return false;
        }
    })();

    // Keep fire-and-forget email calls alive after the HTTP response returns on Workers.
    try {
        getCloudflareContext().ctx.waitUntil(task);
    } catch {
        // Outside OpenNext / Cloudflare request context
    }

    return task;
}

export async function notifyAdmin(subject: string, html: string, replyTo?: string): Promise<boolean> {
    return sendEmail({ to: adminEmail(), subject, html, replyTo });
}

/** Minimal branded wrapper so all emails look consistent. */
export function emailLayout(bodyHtml: string): string {
    const contactEmail = adminEmail();
    return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;color:#2d2a26">
        <div style="font-family:Georgia,serif;font-size:22px;font-weight:bold;color:#4A6741;padding:16px 0;border-bottom:2px solid #eee;letter-spacing:1px">Shakti Yoga Kendra<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:normal;color:#9a8f7f;letter-spacing:2px;text-transform:uppercase;margin-top:2px">Traditional Yoga · Modern Wellness</div></div>
        <div style="padding:24px 0;font-size:15px;line-height:1.6">${bodyHtml}</div>
        <div style="border-top:1px solid #eee;padding-top:16px;font-size:12px;color:#999">Shakti Yoga Kendra · Udupi, Karnataka · <a href="mailto:${contactEmail}" style="color:#999">${contactEmail}</a></div>
    </div>`;
}
