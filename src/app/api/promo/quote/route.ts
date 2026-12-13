import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { isPlanKey, priceFor, regionFor } from '@/lib/pricing';
import { resolvedPlan } from '@/lib/plans';
import { previewCheckoutDiscount } from '@/lib/referral';
import { handleValidationError, readJson, str } from '@/lib/validation';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { normalizeCode, quotePromoCode } from '@/lib/promo';
import { recordAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/promo/quote — the "Apply" button on checkout.
 *
 * The client sends a code and the plan it is looking at. That is all it may send:
 * the price comes from `priceFor` on the server, exactly as `/api/checkout/subscribe`
 * derives it, so what this returns and what the order is created for cannot be
 * steered from the browser. `/api/checkout/subscribe` quotes again at order time
 * regardless, so this endpoint is advisory convenience, never authority.
 *
 * Denied codes answer with the same generic message used for a code that does not
 * exist. Two accounts of failure — "no such campaign" versus "expired" — would turn
 * this endpoint into a way to enumerate campaigns that were never meant to be public.
 */
const round2 = (n: number) => Math.round(n * 100) / 100;

export async function POST(request: Request) {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Please log in first.' }, { status: 401 });

    try {
        const body = await readJson(request);

        // Brute-force guard, per account *and* per IP: a shared office NAT is one
        // customer but many accounts' worth of guesses, and one scripted account can
        // mint many identities. Both windows are short because a real customer types
        // a code from an email at most a handful of times.
        const ip = getClientIp(request);
        const [perUser, perIp] = await Promise.all([
            rateLimit(`promo-quote-user:${session.id}`, 10, 60_000),
            rateLimit(`promo-quote-ip:${ip}`, 30, 60_000),
        ]);
        const blocked = !perUser.allowed || !perIp.allowed;
        if (blocked) {
            const retryAfter = Math.max(perUser.retryAfterSeconds, perIp.retryAfterSeconds);
            // Not a customer-facing secret: this is a rate limit, so say so plainly.
            await recordAudit({
                actorId: session.id,
                actorEmail: session.email,
                action: 'promo.quote_throttled',
                entity: 'PromoCampaign',
                ip,
                after: { code: normalizeCode(body.code) || null },
            });
            return NextResponse.json(
                { error: 'Too many attempts. Please wait a minute and try again.' },
                { status: 429, headers: { 'Retry-After': String(retryAfter) } },
            );
        }

        const rawKey = String(body.planKey ?? body.planType ?? '');
        if (!isPlanKey(rawKey) || rawKey === 'trial') {
            return NextResponse.json({ error: 'Unknown plan.' }, { status: 400 });
        }
        const planKey = rawKey;
        const plan = await resolvedPlan(planKey);
        const region = regionFor(typeof body.region === 'string' ? body.region : session.email);
        const price = priceFor(plan, region);

        const code = str(body.code, { label: 'promo code', max: 40 });
        if (!normalizeCode(code)) {
            return NextResponse.json({ ok: false, message: 'Enter a promo code first.' });
        }

        // What else this checkout already carries, because a non-stacking campaign
        // must refuse to sit on top of a referral discount rather than silently
        // replace the customer's wallet credit.
        const other = await previewCheckoutDiscount(session.id, price.currency, plan.interval, price.amount);
        const otherDiscount = round2(other.creditApplied + other.refereeDiscountApplied);

        const quote = await quotePromoCode({
            code,
            userId: session.id,
            planKey,
            planType: plan.dbPlanType,
            currency: price.currency,
            grossAmount: price.amount,
            otherDiscountAmount: otherDiscount,
        });

        if (!quote.ok) {
            return NextResponse.json({ ok: false, message: quote.message });
        }

        const discountMajor = round2(quote.discountMinor / 100);
        return NextResponse.json({
            ok: true,
            code: quote.code,
            campaignName: quote.campaignName,
            discountType: quote.discountType,
            percent: quote.percent,
            gross: quote.grossMinor / 100,
            discount: discountMajor,
            net: round2((quote.grossMinor - quote.discountMinor) / 100),
            currency: quote.currency,
            otherDiscount,
            fullyFree: quote.discountMinor >= quote.grossMinor,
        });
    } catch (error) {
        return handleValidationError(error);
    }
}

