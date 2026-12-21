"use client";

import { useId, useState } from "react";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function NewsletterSignup() {
    const inputId = useId();
    const errorId = useId();
    const [email, setEmail] = useState("");
    const [status, setStatus] = useState<"idle" | "submitting" | "done" | "error">("idle");
    const [error, setError] = useState("");

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (status === "submitting") return;

        const trimmed = email.trim();
        if (!trimmed) {
            setError("Please enter your email address.");
            setStatus("error");
            return;
        }
        if (!EMAIL_RE.test(trimmed)) {
            setError("Please enter a valid email address.");
            setStatus("error");
            return;
        }

        setStatus("submitting");
        setError("");
        try {
            const res = await fetch("/api/newsletter", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: trimmed }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Could not sign you up.");
            setStatus("done");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not sign you up. Please try again.");
            setStatus("error");
        }
    };

    return (
        <div>
            {status !== "done" && (
                <form className="flex flex-col sm:flex-row gap-2" noValidate onSubmit={handleSubmit}>
                    <div className="w-full">
                        <label
                            htmlFor={inputId}
                            className="block text-xs font-medium text-white/80 mb-1.5"
                        >
                            Email address
                        </label>
                        <div className="flex gap-2">
                            <input
                                id={inputId}
                                name="email"
                                type="email"
                                autoComplete="email"
                                required
                                value={email}
                                onChange={(e) => {
                                    setEmail(e.target.value);
                                    if (status === "error") {
                                        setError("");
                                        setStatus("idle");
                                    }
                                }}
                                placeholder="you@example.com"
                                aria-invalid={status === "error"}
                                aria-describedby={error ? errorId : undefined}
                                className="bg-white/10 border border-white/20 rounded px-4 py-2.5 text-sm w-full text-white focus:outline-none focus:border-secondary placeholder:text-white/40"
                            />
                            <button
                                type="submit"
                                disabled={status === "submitting"}
                                className="px-5 py-2.5 bg-secondary text-white text-xs font-bold uppercase tracking-widest rounded hover:bg-white hover:text-primary transition-colors whitespace-nowrap disabled:opacity-60"
                            >
                                {status === "submitting" ? "Joining…" : "Join"}
                            </button>
                        </div>
                    </div>
                </form>
            )}
            <div aria-live="polite" aria-atomic="true">
                {status === "done" && (
                    <p className="text-sm text-secondary" role="status">
                        Thanks — we&apos;ll be in touch.
                    </p>
                )}
            </div>
            <div aria-live="assertive" aria-atomic="true">
                {error && (
                    <p id={errorId} className="text-xs text-red-300 mt-1.5" role="alert">
                        {error}
                    </p>
                )}
            </div>
        </div>
    );
}
