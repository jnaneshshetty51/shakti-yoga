import { sendEmail, notifyAdmin, emailLayout, ADMIN_EMAIL } from '@/lib/email';

/**
 * One call per website form submission:
 *  1. the admin inbox gets every field (Reply-To = the sender, so "Reply" goes
 *     straight back to them), and
 *  2. the sender gets a confirmation that we received it (Reply-To = admin).
 *
 * Fire-and-forget: a mail outage must never fail the form itself, so errors
 * are logged, not thrown.
 */

export function escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export interface FormSubmission {
    /** Human name of the form, e.g. "Contact form", "Corporate enquiry". */
    form: string;
    name: string;
    email: string;
    /** Label → value rows shown to the admin (empty values are skipped). */
    fields: [string, string | number | null | undefined][];
    /** Override the admin subject line. */
    adminSubject?: string;
    /** Sender confirmation; omit `confirmation` entirely to skip it. */
    confirmation?: { subject: string; bodyHtml: string } | false;
}

export function notifyFormSubmission(sub: FormSubmission): void {
    const firstName = sub.name.trim().split(/\s+/)[0] || 'there';
    const rows = sub.fields
        .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
        .map(
            ([k, v]) =>
                `<tr><td style="padding:6px 12px 6px 0;color:#777;vertical-align:top;white-space:nowrap">${escapeHtml(k)}</td>` +
                `<td style="padding:6px 0;white-space:pre-wrap">${escapeHtml(String(v))}</td></tr>`,
        )
        .join('');

    void notifyAdmin(
        sub.adminSubject || `New ${sub.form}: ${sub.name}`,
        emailLayout(
            `<p><strong>${escapeHtml(sub.form)}</strong> submitted on the website.</p>
             <table style="border-collapse:collapse;font-size:14px">
               <tr><td style="padding:6px 12px 6px 0;color:#777">Name</td><td style="padding:6px 0">${escapeHtml(sub.name)}</td></tr>
               <tr><td style="padding:6px 12px 6px 0;color:#777">Email</td><td style="padding:6px 0"><a href="mailto:${escapeHtml(sub.email)}">${escapeHtml(sub.email)}</a></td></tr>
               ${rows}
             </table>
             <p style="color:#777;font-size:13px">Reply to this email to answer ${escapeHtml(firstName)} directly.</p>`,
        ),
        sub.email,
    ).catch((err) => console.error(`[form-notify] admin email failed (${sub.form})`, err));

    if (sub.confirmation === false) return;
    const conf = sub.confirmation ?? {
        subject: 'We received your message — Shakti Yoga Kendra',
        bodyHtml: `<p>Thank you for writing to Shakti Yoga Kendra. Our team will get back to you within one working day.</p>`,
    };
    sendSubmitterConfirmation(sub.name, sub.email, conf.subject, conf.bodyHtml);
}

/** "We got it" email to whoever filled in a website form (Reply-To = admin inbox). */
export function sendSubmitterConfirmation(name: string, email: string, subject: string, bodyHtml: string): void {
    const firstName = name.trim().split(/\s+/)[0] || 'there';
    void sendEmail({
        to: email,
        subject,
        html: emailLayout(
            `<p>Namaste ${escapeHtml(firstName)},</p>${bodyHtml}
             <p>If anything is urgent, just reply to this email or write to <a href="mailto:${ADMIN_EMAIL}">${ADMIN_EMAIL}</a>.</p>
             <p>With warmth,<br/>Shakti Yoga Kendra</p>`,
        ),
        replyTo: ADMIN_EMAIL,
    }).catch((err) => console.error(`[form-notify] confirmation email failed (${subject})`, err));
}
