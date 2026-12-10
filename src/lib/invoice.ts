import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { prisma } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma/client';

/** Indian financial year label for a date, e.g. "2026-27". */
function financialYear(d: Date): string {
    const y = d.getUTCFullYear();
    const startYear = d.getUTCMonth() >= 3 ? y : y - 1; // Apr = month 3
    return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/**
 * The next sequential invoice number, "SYK/2026-27/000042".
 *
 * Taken from the highest number issued, not a row count: `Invoice.number` is
 * @unique, D1 runs these writes without transactions, and a count-based sequence
 * repeats after any deletion — which threw the create away and lost the receipt.
 */
export async function nextInvoiceNumber(now = new Date()): Promise<string> {
    const fy = financialYear(now);
    const prefix = `SYK/${fy}/`;
    const last = await prisma.invoice.findFirst({
        where: { number: { startsWith: prefix } },
        orderBy: { number: 'desc' },
        select: { number: true },
    });
    const seq = last ? Number.parseInt(last.number.slice(prefix.length), 10) : 0;
    return `${prefix}${String((Number.isFinite(seq) ? seq : 0) + 1).padStart(6, '0')}`;
}

/**
 * Create an Invoice row for a paid payment (idempotent — one per payment).
 * Returns the invoice, or null if the payment isn't eligible.
 */
export async function issueInvoiceForPayment(paymentId: string): Promise<{ id: string; number: string } | null> {
    const existing = await prisma.invoice.findFirst({ where: { paymentId }, select: { id: true, number: true } });
    if (existing) return existing;

    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.status !== 'PAID') return null;

    const sub = await prisma.subscription.findUnique({ where: { userId: payment.userId }, select: { id: true } });

    // Two concurrent callers can pick the same number (no transactions in D1), and
    // `number` is @unique — retrying takes the next one instead of losing the receipt.
    for (let attempt = 0; attempt < 3; attempt++) {
        const number = await nextInvoiceNumber(payment.createdAt);
        try {
            return await prisma.invoice.create({
                data: {
                    number,
                    userId: payment.userId,
                    paymentId: payment.id,
                    subscriptionId: sub?.id ?? null,
                    amountInr: payment.amount, // in `currency`, not necessarily INR — see the field comment in schema.prisma
                    currency: payment.currency,
                    taxInr: 0,
                    status: 'PAID',
                },
                select: { id: true, number: true },
            });
        } catch (e) {
            if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
                const raced = await prisma.invoice.findFirst({ where: { paymentId }, select: { id: true, number: true } });
                if (raced) return raced;
                continue;
            }
            throw e;
        }
    }
    console.error(`[invoice] could not issue an invoice for payment ${paymentId} after 3 attempts`);
    return null;
}

/**
 * The discount lines for a receipt, from the Payment row itself.
 *
 * `Invoice.amountInr` is what was charged, so the pre-discount price is rebuilt by
 * adding the discounts back on. That is exact for these three fields because each is
 * recorded as "₹ off this payment" at the moment the order was created — no re-quote,
 * no campaign lookup, and therefore no chance that editing a campaign later changes a
 * receipt a customer already downloaded.
 */
export function discountLinesForPayment(payment: {
    amount: number;
    creditApplied: number;
    refereeDiscountApplied: number;
    promoDiscountApplied: number;
    promoCode?: string | null;
}): { gross: number; discounts: { label: string; amount: number }[] } {
    const discounts = [
        payment.promoDiscountApplied > 0 ? { label: `Promo code (${payment.promoCode ?? 'applied'})`, amount: payment.promoDiscountApplied } : null,
        payment.creditApplied > 0 ? { label: 'Referral credit', amount: payment.creditApplied } : null,
        payment.refereeDiscountApplied > 0 ? { label: 'Referral discount', amount: payment.refereeDiscountApplied } : null,
    ].filter((d): d is { label: string; amount: number } => d !== null);
    const total = discounts.reduce((sum, d) => sum + d.amount, 0);
    return { gross: Math.round((payment.amount + total) * 100) / 100, discounts };
}

/** Render a one-page A4 tax invoice PDF. */
export async function renderInvoicePdf(input: {
    number: string;
    issuedAt: Date;
    memberName: string;
    memberEmail: string;
    lineItem: string;
    amount: number;
    tax: number;
    currency: string;
    /** Pre-discount price. With `discounts`, the receipt shows the full price and the
     *  lines that bring it down; `amount` always remains the total actually charged. */
    gross?: number;
    discounts?: { label: string; amount: number }[];
}): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]); // A4 portrait
    const { width, height } = page.getSize();
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const sans = await doc.embedFont(StandardFonts.Helvetica);
    const brand = rgb(0.29, 0.4, 0.25);
    const ink = rgb(0.15, 0.15, 0.15);
    const subtle = rgb(0.45, 0.45, 0.45);
    const M = 50;
    let y = height - M;

    const text = (s: string, x: number, yy: number, font = sans, size = 10, color = ink) =>
        page.drawText(s, { x, y: yy, size, font, color });

    text('SHAKTI YOGA KENDRA', M, y, bold, 16, brand);
    text('TAX INVOICE', width - M - bold.widthOfTextAtSize('TAX INVOICE', 14), y, bold, 14, ink);
    y -= 18;
    text('shaktiyoga.in', M, y, sans, 9, subtle);
    y -= 40;

    text(`Invoice no: ${input.number}`, M, y, bold, 10);
    text(`Date: ${input.issuedAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}`, width - M - 180, y, sans, 10);
    y -= 30;

    text('Billed to', M, y, bold, 10);
    y -= 15;
    text(input.memberName, M, y);
    y -= 13;
    text(input.memberEmail, M, y, sans, 9, subtle);
    y -= 40;

    // Table
    page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 1, color: subtle });
    y -= 16;
    text('Description', M, y, bold, 10);
    text('Amount', width - M - 80, y, bold, 10);
    y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.5, color: subtle });
    y -= 20;

    const fmt = (n: number) => `${input.currency} ${n.toLocaleString('en-IN')}`;
    // With discounts on the order, the line item is the full price and the discount
    // lines bridge down to the total, so the receipt shows what was given up as well
    // as what was paid.
    const lineAmount = input.gross != null ? input.gross : input.amount - input.tax;
    text(input.lineItem, M, y);
    text(fmt(lineAmount), width - M - 80, y);
    y -= 18;
    for (const d of input.discounts ?? []) {
        text(d.label, M, y, sans, 9, subtle);
        text(`- ${fmt(d.amount)}`, width - M - 80, y, sans, 9, subtle);
        y -= 18;
    }
    if (input.tax > 0) {
        text('GST', M, y, sans, 9, subtle);
        text(fmt(input.tax), width - M - 80, y, sans, 9, subtle);
        y -= 18;
    }
    page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.5, color: subtle });
    y -= 20;
    text('Total', M, y, bold, 11);
    text(fmt(input.amount), width - M - 80, y, bold, 11);
    y -= 60;

    text('Payment received. This is a computer-generated invoice.', M, y, sans, 8, subtle);

    return doc.save();
}
