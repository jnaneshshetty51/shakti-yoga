/**
 * Membership fee reminders (push + email). Idempotent — safe to re-run.
 *   0 4 * * * cd /var/www/shaktiyoga && node_modules/.bin/tsx scripts/send-fee-reminders.ts
 */
import { prisma } from '../src/lib/prisma';
import { sendFeeReminders } from '../src/lib/fee-reminders';

sendFeeReminders()
    .then(({ checked, sent }) => console.log(`[fee-reminders] ${new Date().toISOString()} — checked ${checked}, sent ${sent}`))
    .catch((err) => {
        console.error('[fee-reminders] failed:', err);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
