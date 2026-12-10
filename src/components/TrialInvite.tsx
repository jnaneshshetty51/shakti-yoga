"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";

const SEEN_KEY = "sy_trial_invite";

// Pages where the person is already buying, already in the trial flow, or
// authenticating — the invitation must not stand in their way there.
const QUIET_PREFIXES = [
    "/checkout",
    "/trial",
    "/welcome",
    "/login",
    "/signup",
    "/forgot-password",
    "/reset-password",
    "/delete-account",
    "/yoga-therapy/start",
    "/admin",
    "/teacher",
    "/dashboard/therapy",
    "/dashboard/billing",
];

function alreadySeen(): boolean {
    try {
        return window.sessionStorage.getItem(SEEN_KEY) === "1";
    } catch {
        return false;
    }
}

function markSeen(): void {
    try {
        window.sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
        /* private mode — worst case the prompt shows again next mount */
    }
}

/**
 * One-per-session invitation to the free trial class, for accounts the server
 * flagged as eligible (`/api/auth/me` → `trialEligible`). It is deliberately a
 * side card rather than a blocking modal: the trial is an offer, never a gate.
 */
export default function TrialInvite() {
    const { user, isLoading } = useAuth();
    const pathname = usePathname();
    const router = useRouter();
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        if (isLoading || !user?.trialEligible || alreadySeen()) return;
        if (QUIET_PREFIXES.some((p) => pathname.startsWith(p))) return;
        const t = setTimeout(() => setVisible(true), 1200);
        return () => clearTimeout(t);
    }, [isLoading, user, pathname]);

    if (!visible) return null;

    const close = () => {
        markSeen();
        setVisible(false);
    };

    const go = (href: string) => {
        markSeen();
        setVisible(false);
        router.push(href);
    };

    return (
        <div
            role="dialog"
            aria-label="Your free trial class"
            className="fixed inset-x-0 bottom-0 z-40 px-3 pb-3 sm:px-5 sm:pb-5 animate-slide-up"
        >
            <div className="mx-auto max-w-md rounded-2xl border border-primary/15 bg-white p-5 shadow-[0_12px_40px_rgba(44,62,50,0.18)]">
                <p className="font-sans text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">
                    Optional · no card needed
                </p>
                <h2 className="mt-1.5 font-serif text-xl text-primary">Your first class is on us</h2>
                <p className="mt-1.5 font-sans text-sm text-text/70">
                    One live Everyday Yoga session, free, before you decide on a plan. Or skip it and
                    start a membership today — either way the daily batches are open to you.
                </p>
                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <button
                        type="button"
                        onClick={() => go("/trial")}
                        className="flex-1 rounded-full bg-primary px-4 py-2.5 text-center font-sans text-xs font-bold uppercase tracking-widest text-white transition-colors hover:bg-primary/90"
                    >
                        Book a Trial
                    </button>
                    <Link
                        href="/programs"
                        onClick={markSeen}
                        className="flex-1 rounded-full border-2 border-primary px-4 py-2.5 text-center font-sans text-xs font-bold uppercase tracking-widest text-primary transition-colors hover:bg-primary hover:text-white"
                    >
                        Explore Paid Classes
                    </Link>
                    <button
                        type="button"
                        onClick={close}
                        className="px-3 py-2 text-center font-sans text-xs font-semibold uppercase tracking-widest text-text/45 transition-colors hover:text-text"
                    >
                        Maybe Later
                    </button>
                </div>
            </div>
        </div>
    );
}
