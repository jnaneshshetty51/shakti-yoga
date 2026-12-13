/**
 * The FAQs shown when nothing has been published in Admin → FAQs yet.
 *
 * Single source for both the website's FAQ section and the mobile
 * `/api/content/faqs` response. They used to be two separate literals and
 * drifted: the API copy promised "Stripe/PayPal", a gateway the studio has
 * never taken, while the site said Razorpay.
 */

export interface FaqItem {
    id: string;
    question: string;
    answer: string;
}

export const FALLBACK_FAQS: FaqItem[] = [
    {
        id: 'fallback-timezones',
        question: 'What time zones do you support?',
        answer: 'We have batches running from 6:00 AM to 10:15 PM IST, which covers most global time zones including US, UK, Europe, and Australia.',
    },
    {
        id: 'fallback-experience',
        question: 'Do I need prior experience?',
        answer: "Not at all. Our Everyday Yoga classes are beginner-friendly, and our 1:1 Therapy is completely personalized to your level.",
    },
    {
        id: 'fallback-missed-class',
        question: 'What if I miss a live class?',
        answer: 'Every live batch is recorded, and the recording appears in the app under Classes shortly after the session, so you can practice at your own convenience.',
    },
    {
        id: 'fallback-payment',
        question: 'How does payment work?',
        answer:
            'On shaktiyoga.in we accept all major international credit/debit cards (Visa, Mastercard, American Express), UPI, and net banking through our secure Razorpay gateway. Pricing is automatically localized in ₹ for India and $ for international practitioners. In the iOS and Android apps, memberships are billed by your Apple App Store or Google Play account instead. You can cancel anytime — on the web from your dashboard, on a phone through your App Store / Play subscription settings — and there is no lock-in.',
    },
];
