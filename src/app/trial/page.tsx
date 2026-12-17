"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { stashReturnIntent } from "@/lib/nav";
import Link from "next/link";

const GOALS = ["Stress Relief", "Flexibility", "Strength", "Weight Loss", "Mental Peace", "Therapy / Healing"];

function TrialEntry({ pending = false }: { pending?: boolean }) {
    return (
        <main className="min-h-screen flex items-center justify-center bg-accent/30 py-20 px-4">
            <div className="max-w-md w-full bg-white p-8 rounded-lg shadow-xl text-center border-t-4 border-secondary">
                <h1 className="font-serif text-3xl text-primary mb-4">Start Your Free Trial</h1>
                <p className="text-text/70 mb-8">Try one live Everyday Yoga group class. No card or payment required.</p>
                {pending ? (
                    <p role="status" className="text-sm text-text/70">Checking your sign-in status…</p>
                ) : (
                    <div className="space-y-4">
                        <Link href="/signup?from=%2Ftrial" className="block w-full py-3.5 bg-secondary text-white font-bold uppercase tracking-widest rounded hover:bg-primary transition-colors">
                            Create Account
                        </Link>
                        <Link href="/login?from=%2Ftrial" className="block w-full py-3.5 border border-primary text-primary font-bold uppercase tracking-widest rounded hover:bg-primary/5 transition-colors">
                            Log In
                        </Link>
                    </div>
                )}
                <p className="mt-6 text-sm text-text/70">
                    Need help finding a class time? <Link href="/contact" className="font-semibold text-primary underline">Contact us</Link>.
                </p>
            </div>
        </main>
    );
}

function TrialContent() {
    const { user, isLoading, refreshUser } = useAuth();
    const router = useRouter();
    const searchParams = useSearchParams();
    const isConsult = searchParams.get("type") === "consult";

    const [goals, setGoals] = useState<string[]>([]);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    const toggleGoal = (g: string) =>
        setGoals((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));

    const startTrial = async () => {
        setError("");
        setSubmitting(true);
        try {
            const res = await fetch("/api/checkout/subscribe", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ planType: "trial" }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Could not start your trial.");

            if (goals.length) {
                await fetch("/api/profile", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ goals: goals.join(", ") }),
                }).catch(() => { });
            }

            await refreshUser();
            router.push("/trial/confirmation");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Something went wrong.");
            setSubmitting(false);
        }
    };

    // Consultations are a therapy-prospect conversation, not a trial — route directly to contact.
    useEffect(() => {
        if (isConsult) {
            router.replace("/contact?type=therapy");
        }
    }, [isConsult, router]);

    useEffect(() => {
        if (!isLoading && !user && !isConsult) stashReturnIntent("/trial");
    }, [isLoading, user, isConsult]);

    if (isConsult) {
        return (
            <main className="min-h-screen flex items-center justify-center bg-accent/30 py-20 px-4">
                <div className="max-w-md w-full bg-white p-8 rounded-lg shadow-xl text-center border-t-4 border-secondary">
                    <h1 className="font-serif text-3xl text-primary mb-4">Connecting to Consultation…</h1>
                    <p className="text-text/70 mb-8">
                        Redirecting to schedule your 15-minute call with a senior therapist…
                    </p>
                    <Link href="/contact?type=therapy" className="block w-full py-3.5 bg-secondary text-white font-bold uppercase tracking-widest rounded hover:bg-primary transition-colors">
                        Click here if not redirected
                    </Link>
                </div>
            </main>
        );
    }

    if (isLoading) return <TrialEntry pending />;
    if (!user) return <TrialEntry />;

    const isAppAdmin = user.role === "admin";
    const isTeacher = user.role === "teacher";
    const alreadyMember =
        user.role === "member_everyday" ||
        user.role === "member_starter" ||
        user.role === "member_therapy" ||
        user.role === "trial" ||
        isAppAdmin ||
        isTeacher;

    return (
        <main className="min-h-screen bg-gray-50 py-12 sm:py-16 px-4">
            <div className="max-w-lg mx-auto">
                <h1 className="font-serif text-3xl text-primary mb-2 text-center">Your Free Trial Class</h1>
                <p className="text-center text-text/60 mb-10">Includes 1 live Everyday Yoga group class (first session free). No card required.</p>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 sm:p-8">
                    {alreadyMember ? (
                        <div className="text-center py-4 space-y-4">
                            <div className="w-14 h-14 mx-auto rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary text-2xl">
                                🌿
                            </div>
                            <h2 className="font-serif text-2xl font-bold text-primary">
                                You Are Already a Member
                            </h2>
                            <p className="text-text/70 text-sm leading-relaxed max-w-sm mx-auto">
                                {isAppAdmin
                                    ? "You are logged in as an Administrator with full platform and schedule access."
                                    : isTeacher
                                    ? "You are logged in as a Yoga Teacher / Instructor. Your classes and attendance are managed in the Teacher Portal."
                                    : user.role === "trial"
                                    ? "You already have an active trial pass. Your complimentary session is ready in your dashboard!"
                                    : "Your active membership gives you complete access to all live daily sessions and practice materials. You don't need a trial pass!"}
                            </p>
                            <div className="pt-2 flex flex-col gap-3">
                                <Link
                                    href={isAppAdmin ? "/admin" : isTeacher ? "/teacher" : "/dashboard"}
                                    className="w-full inline-block py-3.5 bg-primary text-white font-bold uppercase tracking-widest text-xs rounded-xl hover:bg-primary/90 transition-colors shadow-sm"
                                >
                                    {isAppAdmin ? "Go to Admin Panel" : isTeacher ? "Go to Teacher Portal" : "Go to My Dashboard"}
                                </Link>
                                <Link
                                    href={isAppAdmin ? "/admin/schedule" : isTeacher ? "/teacher/classes" : "/dashboard/classes"}
                                    className="w-full inline-block py-3 border border-primary/20 bg-primary/5 text-primary font-bold uppercase tracking-widest text-xs rounded-xl hover:bg-primary/10 transition-colors"
                                >
                                    View Class Schedule
                                </Link>
                                {!isAppAdmin && !isTeacher && (
                                    <Link
                                        href="/programs"
                                        className="w-full inline-block py-3 border border-primary/20 bg-primary/5 text-primary font-bold uppercase tracking-widest text-xs rounded-xl hover:bg-primary/10 transition-colors"
                                    >
                                        Change Plan
                                    </Link>
                                )}
                            </div>
                        </div>
                    ) : (
                        <>
                            <label className="block text-sm font-bold text-gray-600 mb-3 uppercase tracking-widest">
                                What are you hoping for? <span className="font-normal normal-case opacity-60">(optional)</span>
                            </label>
                            <div className="flex flex-wrap gap-2.5 mb-8">
                                {GOALS.map((g) => (
                                    <button
                                        key={g}
                                        type="button"
                                        onClick={() => toggleGoal(g)}
                                        className={`px-4 py-2 rounded-full border text-sm transition-all ${goals.includes(g)
                                            ? "bg-secondary text-white border-secondary font-bold"
                                            : "border-gray-200 text-gray-600 hover:border-secondary/50"}`}
                                    >
                                        {g}
                                    </button>
                                ))}
                            </div>

                            {error && (
                                <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-600 rounded text-sm">{error}</div>
                            )}

                            <button
                                onClick={startTrial}
                                disabled={submitting}
                                className="w-full py-4 bg-secondary text-white font-bold uppercase tracking-widest text-sm rounded hover:bg-primary transition-colors shadow-md disabled:opacity-70"
                            >
                                {submitting ? "Activating…" : "Start Free Trial"}
                            </button>
                            <p className="text-xs text-center text-gray-400 mt-4">
                                Your free trial includes 1 live Everyday Yoga group class. We&apos;ll remind you before it ends — no automatic charge.
                            </p>
                            <div className="mt-6 border-t border-gray-100 pt-5 text-center">
                                <p className="text-xs uppercase tracking-widest text-gray-400 mb-3">Already decided?</p>
                                <Link
                                    href="/checkout?plan=everyday"
                                    className="inline-block w-full py-3 border-2 border-primary text-primary font-bold uppercase tracking-widest text-xs rounded hover:bg-primary hover:text-white transition-colors"
                                >
                                    Skip the trial — choose a plan
                                </Link>
                                <p className="text-xs text-gray-400 mt-3">
                                    A trial was never required. Paying activates your membership straight away.
                                </p>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </main>
    );
}

export default function TrialPage() {
    return (
        <Suspense fallback={<TrialEntry pending />}>
            <TrialContent />
        </Suspense>
    );
}
