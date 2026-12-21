import Link from "next/link";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSocialLinks } from "@/lib/settings";
import { getPlan, formatPrice } from "@/lib/pricing";

export const dynamic = "force-dynamic";

function formatDate(d: Date | null | undefined) {
    if (!d) return null;
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
}

/**
 * What this account has actually paid for recently, from the database. Read
 * outside the component so the render stays pure, and never inferred from the URL.
 */
async function recentConfirmation(userId: string) {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [payment, subscription] = await Promise.all([
        prisma.payment.findFirst({
            where: { userId, status: "PAID", createdAt: { gt: since } },
            orderBy: { createdAt: "desc" },
        }),
        prisma.subscription.findUnique({
            where: { userId },
            include: { currentBatch: { include: { teacher: { select: { name: true } } } } },
        }),
    ]);
    return { payment, subscription };
}

export default async function WelcomePage() {
    const [social, payload] = await Promise.all([getSocialLinks(), getSession()]);

    // This page is also the post-signup landing for people who have never paid, so
    // only a real PAID row is described as a payment.
    const { payment, subscription } = payload
        ? await recentConfirmation(payload.id)
        : { payment: null, subscription: null };

    const plan = payment?.planKey ? getPlan(payment.planKey) : null;
    const renewal = formatDate(subscription?.renewalDate);

    return (
        <main className="min-h-screen flex items-center justify-center bg-primary/5 py-20 px-4">
            <div className="max-w-2xl w-full bg-white p-6 sm:p-12 rounded-lg shadow-xl text-center">
                <div className="w-20 h-20 bg-green-100 text-green-600 rounded-full flex items-center justify-center text-4xl mx-auto mb-6">
                    ✓
                </div>

                {payment ? (
                    <>
                        <h1 className="font-serif text-3xl sm:text-4xl text-primary mb-3">Payment received</h1>
                        <p className="text-lg text-text/70 mb-8">
                            Your {plan?.name ?? "membership"} is active. Namaste 🙏
                        </p>
                        <dl className="mb-10 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-gray-100 bg-gray-100 text-left text-sm sm:grid-cols-2">
                            <div className="bg-white p-4">
                                <dt className="text-xs uppercase tracking-widest text-gray-400">Plan</dt>
                                <dd className="mt-1 font-semibold text-gray-800">{plan?.name ?? subscription?.planType ?? "Membership"}</dd>
                            </div>
                            <div className="bg-white p-4">
                                <dt className="text-xs uppercase tracking-widest text-gray-400">Amount paid</dt>
                                <dd className="mt-1 font-semibold text-gray-800">
                                    {formatPrice(payment.amount, payment.currency)}
                                </dd>
                            </div>
                            <div className="bg-white p-4">
                                <dt className="text-xs uppercase tracking-widest text-gray-400">Payment reference</dt>
                                <dd className="mt-1 font-mono text-xs text-gray-700">
                                    {payment.providerPaymentId ?? payment.providerOrderId ?? payment.id}
                                </dd>
                            </div>
                            <div className="bg-white p-4">
                                <dt className="text-xs uppercase tracking-widest text-gray-400">
                                    {subscription?.status === "CANCELLED" ? "Access until" : renewsLabel(subscription?.recurring, subscription?.planKey)}
                                </dt>
                                <dd className="mt-1 font-semibold text-gray-800">{renewal ?? "One-time payment"}</dd>
                            </div>
                            {subscription?.currentBatch && (
                                <div className="bg-white p-4 sm:col-span-2">
                                    <dt className="text-xs uppercase tracking-widest text-gray-400">Assigned batch</dt>
                                    <dd className="mt-1 font-semibold text-gray-800">
                                        {subscription.currentBatch.name} · {subscription.currentBatch.timeSlot} IST
                                        {subscription.currentBatch.teacher?.name ? ` · Guided by ${subscription.currentBatch.teacher.name}` : ""}
                                    </dd>
                                </div>
                            )}
                        </dl>
                        <div className="mb-10 flex flex-col gap-3 sm:flex-row sm:justify-center">
                            <Link href={`/dashboard/billing/invoice/${payment.id}`} className="px-6 py-3 border-2 border-primary text-primary font-bold uppercase tracking-widest text-xs rounded hover:bg-primary hover:text-white transition-colors">
                                Download receipt
                            </Link>
                            <Link href="/dashboard/classes" className="px-6 py-3 bg-primary text-white font-bold uppercase tracking-widest text-xs rounded hover:bg-secondary transition-colors">
                                Book a class
                            </Link>
                        </div>
                    </>
                ) : (
                    <>
                        <h1 className="font-serif text-4xl text-primary mb-4">Welcome to the Family!</h1>
                        <p className="text-xl text-text/70 mb-12">
                            Your journey to wellness has officially begun. We are so excited to have you with us.
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12 text-left">
                            <div className="p-6 border border-gray-100 rounded-lg bg-gray-50">
                                <div className="text-2xl mb-2">📅</div>
                                <h3 className="font-bold text-gray-800 mb-1">Book Your First Class</h3>
                                <p className="text-sm text-gray-600 mb-4">Select a time slot that works for you.</p>
                                <Link href="/dashboard/classes" className="text-primary font-bold text-sm hover:underline">
                                    Go to Schedule →
                                </Link>
                            </div>

                            <div className="p-6 border border-gray-100 rounded-lg bg-gray-50">
                                <div className="text-2xl mb-2">📱</div>
                                <h3 className="font-bold text-gray-800 mb-1">Join Community</h3>
                                <p className="text-sm text-gray-600 mb-4">Connect with fellow yogis on WhatsApp.</p>
                                <a
                                    href={social.whatsapp || "https://wa.me/917760222478"}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-primary font-bold text-sm hover:underline"
                                >
                                    Join Group →
                                </a>
                            </div>
                        </div>
                    </>
                )}

                <div className="flex flex-col items-center gap-3">
                    <Link
                        href="/dashboard"
                        className="inline-block px-8 py-4 bg-primary text-white font-bold uppercase tracking-widest rounded hover:bg-secondary transition-colors shadow-lg"
                    >
                        Go to Dashboard
                    </Link>
                    {!payment && (
                        <Link href="/programs" className="text-sm text-primary font-semibold hover:text-secondary">
                            Choose a membership →
                        </Link>
                    )}
                </div>
            </div>
        </main>
    );
}

function renewsLabel(recurring: boolean | null | undefined, planKey: string | null | undefined) {
    if (!recurring) return "Paid once until";
    return planKey?.includes("annual") ? "Renews yearly on" : "Renews monthly on";
}
