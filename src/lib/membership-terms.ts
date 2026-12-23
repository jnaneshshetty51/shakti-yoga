/**
 * Single source of truth for approved Shakti Yoga Kendra cancellation, refund,
 * credit, missed-session, pricing currency, and batch timing terms across
 * Terms of Service, Cancellation & Refund Policy, Checkout, and Client FAQ.
 */

export const MEMBERSHIP_TERMS_VERSION = "23 December 2026";

export const CURRENCY_AND_PAYMENT_TERMS = [
    "Prices are shown in Indian Rupees (INR) for visitors and members in India and in US Dollars (USD) for international members, as displayed on Programs and Checkout.",
    "Website subscriptions and plans are processed securely via Razorpay (cards, UPI, net banking, wallets where supported). App-store purchases are billed through Apple App Store or Google Play.",
    "Subscription renewals are automatic unless paused or cancelled before the renewal date. Policy updates apply prospectively from the version date and do not retroactively alter past payments or previously settled cycles.",
] as const;

export const BATCH_TIMING_TERMS = [
    "Join live classes on time according to your assigned or selected batch time (visible in Dashboard → My Classes and on Everyday Yoga in IST and your local time zone).",
    "Everyday Yoga plans operate on structured weekday/batch schedules (see Programs and Everyday Yoga for current batch options).",
    "Maintain a respectful, supportive environment and follow instructor modifications safely.",
    "Do not record, redistribute, or share class content without permission.",
] as const;

export interface MembershipPolicyRules {
    freeTrial: string;
    cancellationOfRenewal: string;
    refundEligibility: {
        monthlyAndStarter: string;
        family: string;
        annual: string;
        therapy: string;
        billingErrors: string;
    };
    unusedCreditsAndRollover: string;
    missedAndLateSessions: string;
    teacherCancelledClasses: string;
    checkoutSummary: string;
}

export const MEMBERSHIP_POLICY_RULES: MembershipPolicyRules = {
    freeTrial:
        "The free trial requires no payment and no card. It includes 1 live Everyday Yoga group session completely free — nothing is charged and no cancellation is needed unless you choose a paid plan afterward.",
    cancellationOfRenewal:
        "You may cancel auto-renewal any time from Dashboard → Plan & Billing (or via Apple App Store / Google Play Subscriptions if purchased in-app). Cancelling stops future billing cycles immediately while keeping your active membership access until the end of the current paid period. Cancelling a renewal is separate from requesting a refund.",
    refundEligibility: {
        monthlyAndStarter:
            "Monthly Everyday Yoga and Starter subscriptions are strictly non-refundable once the billing cycle is paid and started (no full or pro-rated refunds for partial cycles or unattended classes). Cancelling stops future renewals.",
        family:
            "Family plans (Monthly and Annual, covering 2 members on separate accounts) are strictly non-refundable once paid and started. Cancelling stops future renewals; remaining cycle access continues until the period end date.",
        annual:
            "Annual plans (Everyday Yoga · Annual and Yoga Therapy · Annual) are strictly non-refundable once paid and started (no full or pro-rated mid-term refunds). Cancelling stops automatic renewal at the end of the annual term.",
        therapy:
            "1:1 Yoga Therapy plans (Monthly and Annual) are strictly non-refundable once paid and started. Cancelling stops future renewals while preserving active access through the paid cycle.",
        billingErrors:
            "Verified duplicate bank debits or technical payment errors are resolved promptly — email contactus@shaktiyoga.in with your registered email and order/payment reference instead of filing an unverified chargeback.",
    },
    unusedCreditsAndRollover:
        "Unused live group class allowances (Everyday Yoga / Family) and unused 1:1 Yoga Therapy session credits expire at the end of each billing cycle — there is no credit rollover to future cycles.",
    missedAndLateSessions:
        "Missing a scheduled group class or 1:1 session, or cancelling or rescheduling a booked 1:1 Yoga Therapy session less than 24 hours before the scheduled start time, consumes that class allowance or session credit with no refund or rollover. Cancelling or rescheduling a booked 1:1 session at least 24 hours in advance returns that credit to your account for use within the same active billing cycle.",
    teacherCancelledClasses:
        "If Shakti Yoga or your teacher cancels a 1:1 Yoga Therapy session, the session credit is always returned to your account and you are notified by email. If Shakti Yoga cancels a live group class with less than 24 hours' notice without providing a reasonable alternative batch or recording, any session allowance deducted for that class is restored to your current billing cycle.",
    checkoutSummary:
        "Paid monthly, annual, family, and 1:1 plans are non-refundable once started and unused sessions or credits do not roll over. You can cancel anytime from Plan & Billing to stop future renewals.",
};
