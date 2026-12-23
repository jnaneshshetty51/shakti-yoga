"use client";

import React, { useEffect, useState } from "react";
import { LuX, LuCheck, LuBell } from "react-icons/lu";

interface RishikeshWaitlistModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialRoom?: string;
}

export default function RishikeshWaitlistModal({
    isOpen,
    onClose,
    initialRoom = "Private Room",
}: RishikeshWaitlistModalProps) {
    const [roomPreference, setRoomPreference] = useState(initialRoom);
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [phone, setPhone] = useState("");
    const [notes, setNotes] = useState("");
    const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
    const [errorMsg, setErrorMsg] = useState("");

    useEffect(() => {
        setRoomPreference(initialRoom);
    }, [initialRoom]);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim() || !email.trim()) {
            setErrorMsg("Please provide your name and email address.");
            return;
        }
        setStatus("submitting");
        setErrorMsg("");

        try {
            const res = await fetch("/api/contact", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: name.trim(),
                    email: email.trim(),
                    subject: "Retreat Waitlist: Rishikesh Himalayan Sadhana",
                    message: [
                        "Interest: 7-Day Rishikesh Yoga & Wellness Retreat (Next dates to be announced)",
                        `Room Preference: ${roomPreference}`,
                        `Phone / WhatsApp: ${phone.trim() || "Not provided"}`,
                        notes.trim() ? `Notes: ${notes.trim()}` : null,
                    ]
                        .filter(Boolean)
                        .join("\n"),
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || "Could not join waitlist. Please try again.");
            }
            setStatus("success");
        } catch (err) {
            setStatus("error");
            setErrorMsg(err instanceof Error ? err.message : "Could not join waitlist. Please try again.");
        }
    };

    const handleClose = () => {
        setStatus("idle");
        setErrorMsg("");
        onClose();
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
            <div className="bg-[#FAF9F5] w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-white/20">
                <div className="bg-primary text-white px-6 py-5 flex items-center justify-between">
                    <div>
                        <span className="text-[11px] uppercase tracking-widest text-[#E6C29E] font-bold block">
                            Rishikesh Himalayan Sadhana
                        </span>
                        <h3 className="font-serif text-xl sm:text-2xl font-bold mt-0.5">
                            {status === "success" ? "You're on the Waitlist" : "Join the Retreat Waitlist"}
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
                        aria-label="Close waitlist modal"
                    >
                        <LuX className="w-5 h-5" />
                    </button>
                </div>

                <div className="p-6 sm:p-8">
                    {status === "success" ? (
                        <div className="text-center py-4 space-y-4">
                            <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto text-2xl">
                                <LuCheck />
                            </div>
                            <h4 className="font-serif text-xl font-bold text-gray-900">Thank you, {name}</h4>
                            <p className="text-sm text-text/75 leading-relaxed">
                                We have noted your interest in the 7-Day Rishikesh Retreat ({roomPreference}). As soon as the next cohort dates are confirmed, you will receive priority access before public release.
                            </p>
                            <button
                                type="button"
                                onClick={handleClose}
                                className="px-8 py-3 rounded-full bg-primary text-white text-xs font-bold uppercase tracking-widest hover:bg-secondary transition-colors"
                            >
                                Back to Itinerary
                            </button>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div className="p-3.5 rounded-2xl bg-secondary/10 border border-secondary/25 text-xs text-primary flex items-start gap-2.5">
                                <LuBell className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
                                <span>
                                    <strong>Next dates to be announced.</strong> Leave your details below and we will write to you with confirmed dates and room availability.
                                </span>
                            </div>

                            {errorMsg && (
                                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
                                    {errorMsg}
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-text/70 mb-1.5">
                                    Full Name *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="Your full name"
                                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-secondary/40"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-text/70 mb-1.5">
                                        Email Address *
                                    </label>
                                    <input
                                        type="email"
                                        required
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        placeholder="you@example.com"
                                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-secondary/40"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-text/70 mb-1.5">
                                        WhatsApp / Phone (optional)
                                    </label>
                                    <input
                                        type="tel"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        placeholder="+1 / +44 / +91 ..."
                                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-secondary/40"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-text/70 mb-1.5">
                                    Preferred Room Type
                                </label>
                                <select
                                    value={roomPreference}
                                    onChange={(e) => setRoomPreference(e.target.value)}
                                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-secondary/40"
                                >
                                    <option value="Private Room">Private Retreat Room</option>
                                    <option value="Shared Room">Shared Retreat Room (Twin)</option>
                                    <option value="Either Room">Either / Flexible</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-text/70 mb-1.5">
                                    Preferred Timing or Questions (optional)
                                </label>
                                <textarea
                                    rows={2}
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    placeholder="Share preferred travel months or questions about the retreat..."
                                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-secondary/40"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={status === "submitting"}
                                className="w-full py-3.5 rounded-full bg-secondary text-white text-xs font-bold uppercase tracking-widest hover:bg-primary transition-colors shadow-md disabled:opacity-50"
                            >
                                {status === "submitting" ? "Joining Waitlist…" : "Notify Me When Dates Open →"}
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
}
