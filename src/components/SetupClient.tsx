"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SetupClient({ configured }: { configured: boolean }) {
    const router = useRouter();
    const [setupToken, setSetupToken] = useState("");
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const res = await fetch("/api/setup", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ setupToken, name, email, password }),
            });
            const data = await res.json();
            if (!res.ok) {
                setError(data.error || "Setup failed");
                setLoading(false);
                return;
            }
            router.push("/admin");
            router.refresh();
        } catch {
            setError("Network error while creating admin account");
            setLoading(false);
        }
    };

    return (
        <main className="min-h-screen flex items-center justify-center bg-[#FBFAF7] py-12 sm:py-20 px-4">
            <div className="max-w-md w-full bg-white p-6 sm:p-8 rounded-2xl shadow-[0_4px_28px_rgba(16,24,40,0.06)] border border-gray-100">
                <div className="text-center mb-8">
                    <Link href="/" className="font-serif text-3xl font-bold text-primary">
                        Shakti<span className="text-secondary">.</span>
                    </Link>
                    <h1 className="mt-3 text-lg font-medium text-gray-800">Initial Admin Setup</h1>
                    <p className="mt-1 text-xs text-gray-500">
                        Create the first Super Admin account. This page locks permanently once completed.
                    </p>
                </div>

                {!configured && (
                    <div className="mb-4 p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-sm">
                        <code>SETUP_TOKEN</code> is not currently set on this Worker. Run{" "}
                        <code>npx wrangler secret put SETUP_TOKEN</code> to enable initial setup.
                    </div>
                )}

                {error && (
                    <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-sm">
                        {error}
                    </div>
                )}

                <form className="space-y-4" onSubmit={handleSubmit}>
                    <div>
                        <label htmlFor="setupToken" className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">
                            Setup Token
                        </label>
                        <input
                            type="password"
                            id="setupToken"
                            value={setupToken}
                            onChange={(e) => setSetupToken(e.target.value)}
                            required
                            autoComplete="off"
                            className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
                            placeholder="Enter SETUP_TOKEN"
                        />
                    </div>
                    <div>
                        <label htmlFor="name" className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">
                            Full Name
                        </label>
                        <input
                            type="text"
                            id="name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            required
                            className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
                            placeholder="Acharya Swasthik"
                        />
                    </div>
                    <div>
                        <label htmlFor="email" className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">
                            Admin Email
                        </label>
                        <input
                            type="email"
                            id="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                            className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
                            placeholder="admin@shaktiyoga.in"
                        />
                    </div>
                    <div>
                        <label htmlFor="password" className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">
                            Password (min 10 characters)
                        </label>
                        <input
                            type="password"
                            id="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            minLength={10}
                            className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
                            placeholder="••••••••••••"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={loading || !configured}
                        className="w-full py-3 rounded-lg bg-primary text-white font-semibold hover:bg-primary/90 transition disabled:opacity-50"
                    >
                        {loading ? "Creating Admin..." : "Create Super Admin"}
                    </button>
                </form>
            </div>
        </main>
    );
}
