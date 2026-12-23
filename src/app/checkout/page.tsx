"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { useState, useEffect, Suspense } from "react";
import Script from "next/script";
import { useAuth } from "@/context/AuthContext";
import { getPlan, formatPrice, priceFor, regionFor } from "@/lib/pricing";
import { stashReturnIntent } from "@/lib/nav";
import { MEMBERSHIP_POLICY_RULES } from "@/lib/membership-terms";
import {
    inferTimeZoneFromIana,
    normalizeTimeZoneKey,
    type EverydayBatch,
    type TimeZoneKey,
} from "@/lib/batch-schedule";
import BatchSelectionCard from "@/components/checkout/BatchSelectionCard";
import Link from "next/link";

type PendingPayment = {
    id: string;
    planKey: string | null;
    planName: string;
    amount: number;
    currency: string;
    mode: "subscription" | "order";
    orderId: string | null;
    subscriptionId: string | null;
};

function CheckoutContent() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const { user, isLoading, refreshUser } = useAuth();
    const planType = searchParams.get("plan") || "everyday";
    const batchParam = searchParams.get("batch")?.trim() || "";
    const tzParam = searchParams.get("tz");
    // ?region= wins; otherwise the sy_region cookie set by middleware (GeoIP) / the ₹-$ toggle.
    const cookieRegion = typeof document !== "undefined"
        ? document.cookie.match(/(?:^|;\s*)sy_region=(INTL|IN)(?=\s*(?:;|$))/)?.[1]
        : null;
    const region = regionFor(searchParams.get("region") ?? cookieRegion);
    const codePlan = getPlan(planType);
    const isFree = codePlan.interval === "trial";

    const [selectedTz, setSelectedTz] = useState<TimeZoneKey>(
        normalizeTimeZoneKey(tzParam) ?? "IST",
    );
    const [batchState, setBatchState] = useState<{
        loading: boolean;
        supportsBatchSelection: boolean;
        selectedBatch: EverydayBatch | null;
        batchError: string | null;
        batches: EverydayBatch[];
    }>({
        loading: Boolean(batchParam),
        supportsBatchSelection: false,
        selectedBatch: null,
        batchError: null,
        batches: [],
    });

    const [isProcessing, setIsProcessing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [scriptReady, setScriptReady] = useState(false);
    // This customer's unfinished checkouts, and whether one of them is already
    // paid at Razorpay but not yet reconciled into a membership here.
    const [pending, setPending] = useState<PendingPayment[]>([]);
    const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
    // Live pricing (admin /admin/pricing overrides) — /api/plans overlays Setting['plan_overrides'].
    const [livePlan, setLivePlan] = useState<
        { name: string; amount: number; currency: string; features: string[] } | null
    >(null);

    // Promo code, as the server last quoted it for THIS plan and region. Keyed so a
    // currency switch or plan change can never leave a discount from the old price
    // sitting on the new one: the quote simply stops counting, and the code box asks
    // to be re-applied. `/api/checkout/subscribe` quotes the code again anyway.
    const [promoInput, setPromoInput] = useState("");
    const [promoQuote, setPromoQuote] = useState<
        | {
            key: string; code: string; discount: number; gross: number; net: number;
            otherDiscount: number; currency: string; fullyFree: boolean;
        }
        | null
    >(null);
    const [promoBusy, setPromoBusy] = useState(false);
    const [promoMsg, setPromoMsg] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        fetch(`/api/plans?region=${region}`)
            .then((r) => r.json())
            .then((d) => {
                if (cancelled) return;
                const all = [...(d?.plans ?? []), d?.trial].filter(Boolean) as {
                    key: string;
                    name: string;
                    price: number;
                    currency: string;
                    features?: string[];
                }[];
                const match = all.find((p) => p.key === planType);
                if (match) {
                    setLivePlan({
                        name: match.name,
                        amount: match.price,
                        currency: match.currency,
                        features: match.features ?? [],
                    });
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [region, planType]);

    // Keep batch/timezone aligned with URL params (or infer local timezone when absent).
    useEffect(() => {
        const parsedTz = normalizeTimeZoneKey(tzParam);
        if (parsedTz) {
            setSelectedTz(parsedTz);
            return;
        }
        try {
            const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
            setSelectedTz(inferTimeZoneFromIana(browserTz));
        } catch {}
    }, [tzParam]);

    useEffect(() => {
        let cancelled = false;
        setBatchState((prev) => ({ ...prev, loading: true }));
        const qs = new URLSearchParams({ plan: planType });
        if (batchParam) qs.set("batch", batchParam);
        fetch(`/api/batches?${qs.toString()}`)
            .then((r) => r.json())
            .then((d) => {
                if (cancelled) return;
                setBatchState({
                    loading: false,
                    supportsBatchSelection: Boolean(d?.supportsBatchSelection),
                    selectedBatch: d?.selectedBatch ?? null,
                    batchError: d?.batchError ?? null,
                    batches: Array.isArray(d?.batches) ? d.batches : [],
                });
            })
            .catch(() => {
                if (!cancelled) {
                    setBatchState((prev) => ({ ...prev, loading: false }));
                }
            });
        return () => {
            cancelled = true;
        };
    }, [planType, batchParam]);

    const buildCheckoutPath = (overrides?: { region?: "IN" | "INTL"; batch?: string; tz?: TimeZoneKey }) => {
        const params = new URLSearchParams(searchParams.toString());
        params.set("plan", planType);
        params.set("region", overrides?.region ?? region);
        const nextBatch = overrides?.batch !== undefined ? overrides.batch : batchParam;
        if (nextBatch) params.set("batch", nextBatch);
        else params.delete("batch");
        const normalizedTzParam = normalizeTimeZoneKey(tzParam);
        const nextTz = overrides?.tz ?? normalizedTzParam ?? selectedTz;
        if (nextBatch || normalizedTzParam || overrides?.tz) params.set("tz", nextTz);
        return `/checkout?${params.toString()}`;
    };

    const handleBatchSelect = (nextBatchId: string) => {
        router.replace(buildCheckoutPath({ batch: nextBatchId }));
    };

    const handleTzChange = (nextTz: TimeZoneKey) => {
        setSelectedTz(nextTz);
        router.replace(buildCheckoutPath({ tz: nextTz }));
    };

    // A signed-out visitor who came to pay and then signs in from the nav bar
    // (no ?from=) should still land back on this plan and selected batch, not the dashboard.
    useEffect(() => {
        if (!isLoading && !user) {
            stashReturnIntent(buildCheckoutPath());
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isLoading, user, planType, region, batchParam, selectedTz]);

    // Ask the server (never the browser) whether a payment for this account already
    // went through. Covers the tab-closed-mid-payment case: a captured charge is
    // confirmed from Razorpay's own records, so returning here completes the
    // membership instead of presenting a second chance to pay for it.
    useEffect(() => {
        if (!user) return;
        let active = true;
        fetch("/api/checkout/pending", { method: "POST" })
            .then((r) => (r.ok ? r.json() : null))
            .then(async (d) => {
                if (!active || !d) return;
                const results = (d.reconciled ?? []) as { id: string; status: string }[];
                if (results.some((x) => x.status === "PAID")) {
                    await refreshUser();
                    router.replace("/welcome");
                    return;
                }
                setPending((d.payments ?? []) as PendingPayment[]);
                setAwaitingConfirmation(results.some((x) => x.status === "AUTHORISED_AWAITING_WEBHOOK"));
            })
            .catch(() => {});
        return () => {
            active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, planType]);

    if (!isLoading && !user) {
        const returnPath = buildCheckoutPath();
        return (
            <main className="min-h-screen flex items-center justify-center bg-accent/30 py-20 px-4">
                <div className="max-w-md w-full bg-white p-8 rounded-lg shadow-xl text-center">
                    <h1 className="font-serif text-3xl text-primary mb-2">Create Account</h1>
                    <p className="text-text/70 mb-6">
                        Please log in or sign up to complete your {codePlan.name} subscription.
                    </p>
                    <BatchSelectionCard
                        selectedBatch={batchState.selectedBatch}
                        batches={batchState.batches}
                        batchError={batchState.batchError}
                        supportsBatchSelection={batchState.supportsBatchSelection}
                        loading={batchState.loading}
                        selectedTz={selectedTz}
                        onTimeZoneChange={handleTzChange}
                        onSelectBatch={handleBatchSelect}
                    />
                    <div className="space-y-4">
                        <Link href={`/signup?from=${encodeURIComponent(returnPath)}`} className="block w-full py-3 bg-secondary text-white font-bold uppercase tracking-widest rounded hover:bg-primary transition-colors">
                            Create Account
                        </Link>
                        <Link href={`/login?from=${encodeURIComponent(returnPath)}`} className="block w-full py-3 border border-primary text-primary font-bold uppercase tracking-widest rounded hover:bg-primary/5 transition-colors">
                            Log In
                        </Link>
                    </div>
                </div>
            </main>
        );
    }

    const selectedPlan = {
        name: livePlan?.name ?? codePlan.name,
        features: livePlan && livePlan.features.length ? livePlan.features : codePlan.features,
    };
    const price = livePlan
        ? { amount: livePlan.amount, currency: livePlan.currency }
        : priceFor(codePlan, region);
    const priceLabel = formatPrice(price.amount, price.currency);
    const cadence = codePlan.interval === "annual" ? "Billed yearly" : "Billed monthly";
    const pendingHere = pending.find((p) => p.planKey === planType) ?? null;
    const otherPending = pending.filter((p) => p.planKey !== planType);

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const quoteKey = `${planType}:${region}`;
    const promo = promoQuote && promoQuote.key === quoteKey ? promoQuote : null;
    // Every figure below is the server's, not arithmetic done on what the browser
    // guessed — the quote endpoint derives the price from the plan itself.
    const grossAmount = promo ? promo.gross : price.amount;
    const referralDiscount = promo?.otherDiscount ?? 0;
    const promoDiscount = promo?.discount ?? 0;
    const payable = isFree ? 0 : Math.max(0, round2(grossAmount - promoDiscount - referralDiscount));
    const payableLabel = isFree ? "Free" : formatPrice(payable, price.currency);
    const hasDiscount = promoDiscount > 0 || referralDiscount > 0;

    const applyPromo = async (e?: React.FormEvent) => {
        e?.preventDefault();
        const code = promoInput.trim();
        if (!code) {
            setPromoMsg("Enter a promo code first.");
            return;
        }
        setPromoBusy(true);
        setPromoMsg(null);
        try {
            const res = await fetch("/api/promo/quote", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ code, planKey: planType, region }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "We couldn't check that code. Please try again.");
            if (data.ok === false) {
                setPromoQuote(null);
                setPromoMsg(data.message);
                return;
            }
            setPromoQuote({
                key: quoteKey,
                code: data.code,
                discount: data.discount,
                gross: data.gross,
                net: data.net,
                otherDiscount: data.otherDiscount ?? 0,
                currency: data.currency,
                fullyFree: !!data.fullyFree,
            });
        } catch (err) {
            setPromoQuote(null);
            setPromoMsg(err instanceof Error ? err.message : "We couldn't check that code. Please try again.");
        } finally {
            setPromoBusy(false);
        }
    };

    const clearPromo = () => {
        setPromoQuote(null);
        setPromoMsg(null);
        setPromoInput("");
    };

    const finish = async () => {
        await refreshUser();
        router.push("/welcome");
    };

    // Creates (or reuses — see /api/checkout/subscribe) the server-side checkout,
    // then opens Razorpay. Retrying a failed payment comes back through here and
    // gets the same order/subscription, not a fresh one.
    const startPayment = async () => {
        setError(null);
        if (batchState.batchError) {
            setError(batchState.batchError);
            return;
        }
        setIsProcessing(true);

        try {
            const res = await fetch("/api/checkout/subscribe", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    planKey: planType,
                    region,
                    ...(batchState.selectedBatch ? { batchId: batchState.selectedBatch.id } : batchParam ? { batchId: batchParam } : {}),
                    // Only the code. The discount it produces is computed server-side
                    // at order time; nothing here tells the server what to charge.
                    ...(promo ? { promoCode: promo.code } : {}),
                }),
            });
            const data = await res.json();

            if (res.status === 403 && data.assessmentRequired) {
                setIsProcessing(false);
                router.push("/yoga-therapy/intake");
                return;
            }
            if (!res.ok) {
                if (data.batchInvalid) {
                    setBatchState((prev) => ({
                        ...prev,
                        selectedBatch: null,
                        batchError: data.error || "Selected batch is no longer available.",
                    }));
                }
                throw new Error(data.error || "Checkout failed");
            }

            if (data.free) {
                await finish();
                return;
            }

            if (!scriptReady || typeof window.Razorpay !== "function") {
                throw new Error("Payment library is still loading. Please try again in a moment.");
            }

            const isSubscription = data.mode === "subscription" || !!data.subscriptionId;
            const rzpOptions: RazorpayOptions = {
                key: data.keyId,
                name: "Shakti Yoga",
                description: `${data.planName}${isSubscription ? "" : " — one payment"}`,
                prefill: data.prefill,
                theme: { color: "#4A6741" },
                modal: {
                    ondismiss: () => {
                        setIsProcessing(false);
                        setError("Payment was cancelled. Nothing was charged — you can try again.");
                    },
                },
                handler: async (response) => {
                    try {
                        const verifyRes = await fetch("/api/checkout/verify", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify(response),
                        });
                        const verifyData = await verifyRes.json();
                        if (!verifyRes.ok) {
                            throw new Error(verifyData.error || "Payment verification failed");
                        }
                        await finish();
                    } catch (err) {
                        // The charge may well be fine and only our confirmation call
                        // failed — say so instead of implying the money was lost.
                        setError(
                            `${err instanceof Error ? err.message : "Payment verification failed"} ` +
                            "If Razorpay took the payment, your membership appears here within a minute.",
                        );
                        setIsProcessing(false);
                    }
                },
                ...(isSubscription
                    ? { subscription_id: data.subscriptionId }
                    : { order_id: data.orderId, amount: data.amount, currency: data.currency }),
            };

            const rzp = new window.Razorpay(rzpOptions);
            rzp.on("payment.failed", (response) => {
                const detail = (response as { error?: { description?: string } })?.error?.description;
                setIsProcessing(false);
                setError(detail ? `Payment failed: ${detail}` : "Payment failed. Your account was not charged.");
                // Razorpay records the failure asynchronously; pick it up so the
                // stale "resume" prompt doesn't offer a dead order.
                setPending([]);
            });
            rzp.open();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
            setIsProcessing(false);
        }
    };

    const handleCheckout = (e: React.FormEvent) => {
        e.preventDefault();
        void startPayment();
    };

    const handleCurrencyChange = async (nextRegion: "IN" | "INTL") => {
        try {
            await fetch("/api/region", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ region: nextRegion }),
            });
        } catch {}
        const params = new URLSearchParams(searchParams.toString());
        params.set("region", nextRegion);
        router.replace(`/checkout?${params.toString()}`);
    };

    return (
        <main className="min-h-screen bg-gray-50 py-12 px-4">
            <Script
                src="https://checkout.razorpay.com/v1/checkout.js"
                onLoad={() => setScriptReady(true)}
                onReady={() => setScriptReady(true)}
            />
            <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Order Summary */}
                <div className="bg-white p-6 sm:p-8 rounded-lg shadow-sm border border-gray-200 h-fit">
                    <div className="flex justify-between items-center mb-6">
                        <h2 className="font-serif text-2xl text-primary">Order Summary</h2>
                        {!isFree && (
                            <div className="inline-flex rounded-full border border-gray-200 p-0.5 bg-gray-50 text-xs font-semibold">
                                <button
                                    type="button"
                                    onClick={() => handleCurrencyChange("IN")}
                                    className={`px-2.5 py-1 rounded-full transition-colors ${region === "IN" ? "bg-primary text-white shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
                                >
                                    ₹ INR
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleCurrencyChange("INTL")}
                                    className={`px-2.5 py-1 rounded-full transition-colors ${region === "INTL" ? "bg-primary text-white shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
                                >
                                    $ USD
                                </button>
                            </div>
                        )}
                    </div>
                    <div className="flex justify-between items-baseline mb-4 pb-4 border-b border-gray-100">
                        <div>
                            <h3 className="font-bold text-lg text-gray-800">{selectedPlan.name}</h3>
                            <p className="text-sm text-gray-500">
                                {isFree ? "1 free trial class" : cadence}
                            </p>
                        </div>
                        <div className="text-2xl font-bold text-primary">
                            {isFree ? "Free" : priceLabel}
                        </div>
                    </div>

                    <ul className="space-y-3 mb-6">
                        {selectedPlan.features.map((feature, i) => (
                            <li key={i} className="text-sm text-gray-600 flex items-center gap-2">
                                <span className="text-green-500">✓</span> {feature}
                            </li>
                        ))}
                    </ul>

                    <BatchSelectionCard
                        selectedBatch={batchState.selectedBatch}
                        batches={batchState.batches}
                        batchError={batchState.batchError}
                        supportsBatchSelection={batchState.supportsBatchSelection}
                        loading={batchState.loading}
                        selectedTz={selectedTz}
                        onTimeZoneChange={handleTzChange}
                        onSelectBatch={handleBatchSelect}
                    />

                    {!isFree && (
                        <div className="mb-6 pt-4 border-t border-gray-100">
                            <label htmlFor="promo-code" className="block text-xs font-semibold uppercase tracking-widest text-gray-500 mb-2">
                                Promo code
                            </label>
                            {promo ? (
                                <div className="flex items-center justify-between gap-3 p-3 bg-green-50 border border-green-200 rounded">
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-green-800 truncate">
                                            {promo.code} applied
                                        </p>
                                        <p className="text-xs text-green-700">
                                            {formatPrice(promo.discount, promo.currency)} off
                                            {promo.fullyFree ? " — this membership is free" : ""}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={clearPromo}
                                        className="text-xs font-bold uppercase tracking-widest text-green-800 underline hover:text-green-950 shrink-0"
                                    >
                                        Remove
                                    </button>
                                </div>
                            ) : (
                                <form onSubmit={applyPromo} className="flex gap-2">
                                    <input
                                        id="promo-code"
                                        type="text"
                                        value={promoInput}
                                        onChange={(e) => {
                                            setPromoInput(e.target.value.toUpperCase());
                                            setPromoMsg(null);
                                        }}
                                        placeholder="Enter code"
                                        autoComplete="off"
                                        maxLength={40}
                                        className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded text-sm uppercase tracking-widest focus:outline-none focus:ring-2 focus:ring-primary/30"
                                    />
                                    <button
                                        type="submit"
                                        disabled={promoBusy}
                                        className="px-4 py-2 border border-primary text-primary text-sm font-bold uppercase tracking-widest rounded hover:bg-primary/5 disabled:opacity-60"
                                    >
                                        {promoBusy ? "Checking…" : "Apply"}
                                    </button>
                                </form>
                            )}
                            {promoMsg && <p role="alert" className="mt-2 text-xs text-red-600">{promoMsg}</p>}
                            {promoQuote && !promo && (
                                <p className="mt-2 text-xs text-amber-700">
                                    This code was quoted for a different plan or currency. Tap Apply to use it here.
                                </p>
                            )}
                        </div>
                    )}

                    <div className="pt-4 border-t border-gray-100 space-y-2 text-sm">
                        <div className="flex justify-between text-gray-600">
                            <span>{selectedPlan.name}</span>
                            <span className={hasDiscount ? "line-through" : ""}>
                                {formatPrice(grossAmount, price.currency)}
                            </span>
                        </div>
                        {promoDiscount > 0 && (
                            <div className="flex justify-between text-green-700">
                                <span>Promo code {promo?.code}</span>
                                <span>− {formatPrice(promoDiscount, price.currency)}</span>
                            </div>
                        )}
                        {referralDiscount > 0 && (
                            <div className="flex justify-between text-green-700">
                                <span>Referral credit</span>
                                <span>− {formatPrice(referralDiscount, price.currency)}</span>
                            </div>
                        )}
                        <div className="flex justify-between items-center pt-2 font-bold text-lg text-gray-900">
                            <span>Total</span>
                            <span>{payableLabel}</span>
                        </div>
                        {!isFree && payable === 0 && (
                            <p className="text-xs text-gray-500">
                                Your code covers the full price — no payment will be taken.
                            </p>
                        )}
                    </div>
                </div>

                {/* Payment */}
                <div className="bg-white p-6 sm:p-8 rounded-lg shadow-sm border border-gray-200">
                    <h2 className="font-serif text-2xl text-primary mb-6">
                        {isFree ? "Confirm" : "Payment"}
                    </h2>

                    {error && (
                        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded text-sm">
                            {error} Trouble paying?{" "}
                            <Link href="/dashboard/support" className="font-semibold underline hover:text-red-900">
                                Contact support
                            </Link>.
                        </div>
                    )}

                    <form onSubmit={handleCheckout} className="space-y-6">
                        {awaitingConfirmation && (
                            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded text-sm">
                                Razorpay already authorised a payment on this account. Your membership
                                switches on as soon as the payment notification lands — this page updates
                                by itself.{" "}
                                <Link href="/dashboard/billing" className="font-semibold underline hover:text-amber-700">
                                    Check billing status
                                </Link>
                                .
                            </div>
                        )}

                        {!awaitingConfirmation && pendingHere && (
                            <div className="p-3 bg-accent/60 border border-primary/20 rounded text-sm text-text/80">
                                <p className="font-semibold text-primary">
                                    You have an unfinished payment for {pendingHere.planName}.
                                </p>
                                <p className="mt-1 text-xs">
                                    Continuing picks up the same Razorpay checkout — you are only charged
                                    once you complete it.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => void startPayment()}
                                    disabled={isProcessing}
                                    className="mt-2 text-xs font-bold uppercase tracking-widest text-secondary underline underline-offset-2 disabled:opacity-60"
                                >
                                    {isProcessing ? "Opening payment..." : "Resume payment"}
                                </button>
                            </div>
                        )}

                        {!awaitingConfirmation && otherPending.length > 0 && (
                            <p className="text-xs text-gray-500">
                                Also unfinished:{" "}
                                {otherPending.map((p, i) => (
                                    <span key={p.id}>
                                        {i > 0 && ", "}
                                        <Link href={`/checkout?plan=${p.planKey}&region=${region}`} className="underline hover:text-primary">
                                            {p.planName}
                                        </Link>
                                    </span>
                                ))}
                                .
                            </p>
                        )}

                        {!isFree && (
                            <p className="text-sm text-gray-600">
                                You&apos;ll complete your payment securely through Razorpay (UPI, cards,
                                net banking and wallets where supported) in {region === "IN" ? "INR (₹)" : "USD ($)"}. Your membership activates as soon as the
                                payment succeeds.
                            </p>
                        )}

                        {!isFree && (
                            <p className="text-xs text-gray-600 bg-accent/20 border border-primary/15 rounded-lg p-3 leading-relaxed">
                                {MEMBERSHIP_POLICY_RULES.checkoutSummary}
                            </p>
                        )}

                        <div className="flex items-start gap-3">
                            <input type="checkbox" id="terms" required className="mt-1" />
                            <label htmlFor="terms" className="text-xs text-gray-600">
                                I agree to the <Link href="/terms" className="underline">Terms of Service</Link>,{" "}
                                <Link href="/refund-policy" className="underline">Cancellation &amp; Refund Policy</Link>, and{" "}
                                <Link href="/privacy" className="underline">Privacy Policy</Link>.
                                {!isFree && ` I authorise Shakti Yoga to charge ${payableLabel} for this subscription.`}
                            </label>
                        </div>

                        <button
                            type="submit"
                            disabled={isProcessing || Boolean(batchState.batchError)}
                            className="w-full py-4 bg-primary text-white font-bold uppercase tracking-widest rounded hover:bg-secondary transition-colors disabled:opacity-70 flex justify-center items-center gap-2"
                        >
                            {isProcessing
                                ? "Processing..."
                                : isFree
                                    ? "Start Free Trial"
                                    : payable === 0
                                        ? "Claim free membership"
                                        : `Pay ${payableLabel}`}
                        </button>

                        <div className="text-center">
                            <Link href="/programs" className="text-xs text-gray-400 hover:text-gray-600">Cancel and go back</Link>
                        </div>
                    </form>
                </div>
            </div>
        </main>
    );
}

export default function CheckoutPage() {
    return (
        <Suspense fallback={<div className="p-20 text-center">Loading checkout...</div>}>
            <CheckoutContent />
        </Suspense>
    );
}
