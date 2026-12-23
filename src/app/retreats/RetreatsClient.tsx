"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import {
    formatCohortDateRange,
    isConfirmedFutureCohort,
    matchesRetreatKey,
    type RetreatsOverview,
} from "@/lib/retreats-shared";

interface Retreat {
    id: string;
    kind: "RETREAT" | "WORKSHOP" | "EVENT";
    name: string;
    location: string | null;
    startDate: string;
    endDate: string;
    description: string | null;
    price: number | null;
    currency: string;
    status?: string;
    converted?: { amount: number; currency: "INR" | "USD" } | null;
}

const KIND_LABEL: Record<string, string> = { RETREAT: "Retreat", WORKSHOP: "Workshop", EVENT: "Event" };

const DAILY_RHYTHM = [
    { time: "06:00 AM", title: "Brahma Muhurta Pranayama & Japa", desc: "Awaken with silent breath awareness, cleansing kriyas, and centering." },
    { time: "07:30 AM", title: "Traditional Hatha & Dynamic Flow", desc: "Two hours of mindful asana practice with hands-on anatomical alignment." },
    { time: "10:30 AM", title: "Mindful Sattvic Brunch", desc: "Nourishing, fresh, farm-to-table Ayurvedic nourishment." },
    { time: "02:00 PM", title: "Yogic Philosophy & Self-Inquiry", desc: "Discourses on Patanjali's Yoga Sutras and the Devi meditative lineage." },
    { time: "05:00 PM", title: "Sunset Restorative & Yoga Nidra", desc: "Gentle restorative holds, sound frequency attunement, and deep nervous system reset." },
    { time: "07:30 PM", title: "Evening Satsang & Gentle Reflection", desc: "Q&A with teachers, community sharing, and mindful silence until morning." },
];

export default function RetreatsClient({
    workshopImage,
    retreatImage,
    overview,
    initialInterest,
}: {
    workshopImage: string;
    retreatImage: string;
    overview: RetreatsOverview;
    initialInterest?: string;
}) {
    const { rishikesh, udupi } = overview.flagships;
    const validInterests = new Set([
        rishikesh.waitlistInterest,
        udupi.waitlistInterest,
        "Online Weekend Intensives",
        "Either / Any Upcoming Cohort",
    ]);
    const defaultInterest =
        initialInterest && validInterests.has(initialInterest)
            ? initialInterest
            : rishikesh.waitlistInterest;

    const [retreats, setRetreats] = useState<Retreat[] | null>(null);
    const [waitlistStatus, setWaitlistStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
    const [formData, setFormData] = useState({
        name: "",
        email: "",
        phone: "",
        interest: defaultInterest,
        message: "",
    });

    useEffect(() => {
        fetch("/api/retreats")
            .then((r) => r.json())
            .then((d) => {
                const rows: Retreat[] = d.retreats || [];
                // Flagship retreats render in the curated cards below with canonical date/button state;
                // only surface additional non-flagship confirmed future retreats/workshops/events here.
                const now = new Date();
                const filtered = rows.filter(
                    (r) =>
                        isConfirmedFutureCohort(
                            { status: r.status ?? "PUBLISHED", startDate: r.startDate, endDate: r.endDate },
                            now,
                        ) &&
                        !matchesRetreatKey(r, "rishikesh") &&
                        !matchesRetreatKey(r, "udupi"),
                );
                setRetreats(filtered);
            })
            .catch(() => setRetreats([]));
    }, []);

    const handleWaitlistSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setWaitlistStatus("submitting");
        try {
            const res = await fetch("/api/contact", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: formData.name,
                    email: formData.email,
                    subject: `Retreat Inquiry: ${formData.interest}`,
                    message: `Phone: ${formData.phone || "Not provided"}\nInterest: ${formData.interest}\nNotes: ${formData.message}`,
                }),
            });
            if (!res.ok) throw new Error("Submission failed");
            setWaitlistStatus("success");
        } catch {
            setWaitlistStatus("error");
        }
    };

    return (
        <main className="bg-background min-h-screen">
            <PageHeader
                title="Workshops & Sanctuary Retreats"
                subtitle="Immerse yourself beyond weekly screens. Deepen your sadhana, master therapeutic alignment, and reconnect with your essence in sacred landscapes."
            />

            {/* Scheduled Database Retreats (if any are actively booked) */}
            {retreats && retreats.length > 0 && (
                <section className="py-12 px-4 sm:px-8 max-w-6xl mx-auto">
                    <h2 className="font-serif text-2xl sm:text-3xl text-primary mb-6">Upcoming Scheduled Bookings</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                        {retreats.map((r) => (
                            <Link
                                key={r.id}
                                href={`/retreats/${r.id}`}
                                className="block bg-white border border-primary/10 rounded-2xl shadow-sm p-6 hover:shadow-md transition-shadow"
                            >
                                <span className="text-xs font-bold uppercase tracking-widest text-secondary">{KIND_LABEL[r.kind]}</span>
                                <h3 className="font-serif text-2xl text-text mt-2">{r.name}</h3>
                                <p className="text-sm text-text/60 mt-1">{formatCohortDateRange(r.startDate, r.endDate)}</p>
                                {r.location && <p className="text-sm text-text/70 mt-1">📍 {r.location}</p>}
                                {r.price != null && (
                                    <p className="text-base font-bold text-primary mt-4">
                                        {r.currency === "USD" ? "$" : "₹"}{r.price.toLocaleString(r.currency === "USD" ? "en-US" : "en-IN")}
                                        {r.converted && (
                                            <span className="ml-2 text-sm font-normal text-text/55">
                                                ≈ {r.converted.currency === "USD" ? "$" : "₹"}
                                                {r.converted.amount.toLocaleString(r.converted.currency === "USD" ? "en-US" : "en-IN")}
                                            </span>
                                        )}
                                    </p>
                                )}
                            </Link>
                        ))}
                    </div>
                </section>
            )}

            {/* Flagship Immersion Showcases */}
            <section id="retreat-immersions" className="scroll-mt-24 py-16 sm:py-20 px-4 sm:px-8 max-w-6xl mx-auto">
                <div className="text-center max-w-2xl mx-auto mb-14">
                    <span className="text-secondary text-xs font-bold uppercase tracking-widest block mb-2">Signature Gatherings</span>
                    <h2 className="font-serif text-3xl sm:text-4xl text-primary">In-Person Sadhana Immersions</h2>
                    <p className="text-text/70 text-sm sm:text-base mt-3">
                        Curated residential retreats led by Acharya Swasthik and senior teachers in India’s most spiritually resonant sanctuaries.
                    </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 sm:gap-10">
                    {overview.flagshipList.map((cohort) => (
                        <div key={cohort.key} className="bg-white rounded-3xl overflow-hidden border border-primary/10 shadow-sm hover:shadow-md transition-all flex flex-col">
                            <div className="relative aspect-video w-full">
                                <Image
                                    src={cohort.image ?? retreatImage}
                                    alt={cohort.title}
                                    fill
                                    className="object-cover"
                                    sizes="(min-width: 1024px) 50vw, 100vw"
                                />
                                <div className="absolute top-4 left-4 bg-white/95 backdrop-blur-sm px-3.5 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest text-secondary shadow-sm">
                                    {cohort.tag}
                                </div>
                                <div className="absolute bottom-4 right-4 bg-black/65 backdrop-blur-sm text-white px-3 py-1 rounded-full text-xs font-medium">
                                    {cohort.badgeLabel}
                                </div>
                            </div>
                            <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between">
                                <div>
                                    <p className="text-xs font-bold text-secondary uppercase tracking-widest">{cohort.seasonEyebrow}</p>
                                    <h3 className="font-serif text-2xl text-primary mt-1 mb-2">{cohort.title}</h3>
                                    <p className="text-xs text-text/60 mb-5 flex items-center gap-1.5">
                                        <span>📍</span> {cohort.location}
                                    </p>
                                    <ul className="space-y-2.5 mb-6 text-sm text-text/80 font-sans">
                                        {cohort.highlights.map((h, i) => (
                                            <li key={i} className="flex items-start gap-2.5">
                                                <span className="text-secondary mt-0.5">✦</span>
                                                <span>{h}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                                {cohort.canReserve && cohort.detailHref ? (
                                    <Link
                                        href={cohort.detailHref}
                                        className="block w-full py-3 bg-secondary text-white text-center font-sans text-xs font-bold uppercase tracking-widest rounded-xl hover:bg-primary transition-colors shadow-sm"
                                    >
                                        {cohort.ctaLabel}
                                    </Link>
                                ) : (
                                    <div className="space-y-2.5">
                                        <a
                                            href="#inquiry-form"
                                            onClick={() => setFormData((prev) => ({ ...prev, interest: cohort.waitlistInterest }))}
                                            className="block w-full py-3 bg-primary text-white text-center font-sans text-xs font-bold uppercase tracking-widest rounded-xl hover:bg-secondary transition-colors shadow-sm"
                                        >
                                            {cohort.ctaLabel}
                                        </a>
                                        {cohort.detailHref && (
                                            <Link
                                                href={cohort.detailHref}
                                                className="block w-full py-2.5 border border-primary/20 text-primary text-center font-sans text-xs font-semibold uppercase tracking-widest rounded-xl hover:bg-primary/5 transition-colors"
                                            >
                                                View 7-Day Itinerary →
                                            </Link>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            {/* Daily Rhythm Section */}
            <section id="online-workshops" aria-labelledby="online-workshops-title" className="scroll-mt-24 px-4 sm:px-8 pb-16 sm:pb-20 max-w-6xl mx-auto">
                <div className="grid md:grid-cols-2 overflow-hidden bg-white rounded-3xl border border-primary/10 shadow-sm">
                    <div className="relative aspect-video w-full self-center">
                        <Image
                            src={workshopImage}
                            alt="Yoga Workshops and Intensives"
                            fill
                            className="object-cover"
                            sizes="(min-width: 768px) 50vw, 100vw"
                        />
                    </div>
                    <div className="flex flex-col justify-center p-6 sm:p-8">
                        <span className="text-secondary text-xs font-bold uppercase tracking-widest mb-2">Online Weekend Intensives</span>
                        <h2 id="online-workshops-title" className="font-serif text-2xl sm:text-3xl text-primary">Workshops &amp; Masterclasses</h2>
                        <p className="text-sm text-text/75 mt-3 leading-relaxed">
                            Explore pranayama, yoga for spine health, and the Patanjali Yoga Sutras in focused online sessions.
                        </p>
                        <a
                            href="#inquiry-form"
                            onClick={() => setFormData((prev) => ({ ...prev, interest: "Online Weekend Intensives" }))}
                            className="self-start mt-5 px-4 py-3 bg-primary text-white text-xs font-bold uppercase tracking-wider rounded-xl hover:bg-secondary transition-colors"
                        >
                            Ask About Upcoming Workshops →
                        </a>
                    </div>
                </div>
            </section>

            <section className="py-16 sm:py-20 px-4 sm:px-8 bg-accent/30">
                <div className="max-w-4xl mx-auto">
                    <div className="text-center mb-12">
                        <span className="text-secondary text-xs font-bold uppercase tracking-widest block mb-2">The Sanctuary Flow</span>
                        <h2 className="font-serif text-3xl text-primary">A Day in the Retreat Sadhana</h2>
                        <p className="text-text/70 text-sm mt-2">
                            Structured intentionally to harmonize biological rhythms with ancient yogic science.
                        </p>
                    </div>

                    <div className="space-y-4">
                        {DAILY_RHYTHM.map((item, idx) => (
                            <div key={idx} className="bg-white p-5 sm:p-6 rounded-2xl border border-primary/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                                <div className="flex items-center gap-4 sm:w-1/3">
                                    <span className="font-mono text-xs font-bold text-secondary bg-secondary/10 px-2.5 py-1 rounded-full">
                                        {item.time}
                                    </span>
                                    <h4 className="font-serif font-bold text-base text-text">{item.title}</h4>
                                </div>
                                <p className="text-xs sm:text-sm text-text/70 sm:w-2/3 font-sans leading-relaxed">
                                    {item.desc}
                                </p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* What's Included */}
            <section className="py-16 sm:py-20 px-4 sm:px-8 max-w-5xl mx-auto">
                <h2 className="font-serif text-3xl text-primary text-center mb-10">Everything Thoughtfully Provided</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
                    {[
                        { icon: "🏡", title: "Sacred Accommodations", desc: "Private and twin-share eco-luxury rooms surrounded by tranquil natural landscapes." },
                        { icon: "🥗", title: "Ayurvedic Sattvic Cuisine", desc: "Three daily organic meals customized to balance Pitta, Vata, and Kapha doshas." },
                        { icon: "🧘", title: "All Mats & Props Provided", desc: "Handcrafted cotton mats, cork blocks, straps, and meditation bolsters ready for you." },
                        { icon: "🌿", title: "Personal Health Consultation", desc: "Comprehensive 1:1 nadi pariksha (pulse) and spine assessment with Acharya Swasthik." },
                        { icon: "🌊", title: "Sacred Excursions", desc: "Private sunrise boat ceremonies on the holy river and serene quiet forest walks." },
                        { icon: "🤝", title: "Lifelong Alumni Circle", desc: "Join our dedicated alumni WhatsApp sangha for continuing guidance post-retreat." },
                    ].map((inc, i) => (
                        <div key={i} className="bg-white p-6 rounded-2xl border border-primary/10 shadow-sm">
                            <span className="text-3xl block mb-3">{inc.icon}</span>
                            <h3 className="font-serif text-lg font-bold text-text mb-1">{inc.title}</h3>
                            <p className="text-xs text-text/70 leading-relaxed font-sans">{inc.desc}</p>
                        </div>
                    ))}
                </div>
            </section>

            {/* Waitlist & Cohort Inquiry Form */}
            <section id="inquiry-form" className="py-16 sm:py-24 px-4 sm:px-8 bg-stone-900 text-white scroll-mt-20">
                <div className="max-w-2xl mx-auto">
                    <div className="text-center mb-10">
                        <span className="text-secondary text-xs font-bold uppercase tracking-widest block mb-2">Priority Registration</span>
                        <h2 className="font-serif text-3xl sm:text-4xl text-white">Join the Retreat Waitlist</h2>
                        <p className="text-white/70 text-sm mt-3">
                            Cohorts are deliberately capped at 14 practitioners to preserve deep personal mentorship. Let us know your interest to receive first access to dates and bookings.
                        </p>
                    </div>

                    {waitlistStatus === "success" ? (
                        <div className="bg-white/10 border border-secondary/40 p-8 rounded-3xl text-center space-y-3">
                            <span className="text-4xl block">🙏</span>
                            <h3 className="font-serif text-2xl text-white">Thank You, Seeker</h3>
                            <p className="text-white/80 text-sm">
                                Your application has been received. Our retreat coordinator will be in touch with detailed brochure materials, dates, and preliminary interview scheduling.
                            </p>
                        </div>
                    ) : (
                        <form onSubmit={handleWaitlistSubmit} className="bg-white/5 border border-white/10 p-6 sm:p-8 rounded-3xl space-y-4 backdrop-blur-sm">
                            {waitlistStatus === "error" && (
                                <div className="p-3 rounded-lg bg-red-500/20 border border-red-500/30 text-red-200 text-xs">
                                    Something went wrong sending your request. Please email us directly at contactus@shaktiyoga.in
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-white/70 mb-1">Full Name</label>
                                    <input
                                        type="text"
                                        required
                                        value={formData.name}
                                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                        placeholder="Your Name"
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:border-secondary"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-white/70 mb-1">Email Address</label>
                                    <input
                                        type="email"
                                        required
                                        value={formData.email}
                                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                        placeholder="name@email.com"
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:border-secondary"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-white/70 mb-1">Phone / WhatsApp (optional)</label>
                                    <input
                                        type="tel"
                                        value={formData.phone}
                                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                        placeholder="+1 / +44 / +91 ..."
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:border-secondary"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-white/70 mb-1">Preferred Immersion</label>
                                    <select
                                        value={formData.interest}
                                        onChange={(e) => setFormData({ ...formData, interest: e.target.value })}
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-stone-800 border border-white/20 text-white text-sm focus:outline-none focus:border-secondary"
                                    >
                                        <option value={rishikesh.waitlistInterest}>
                                            {rishikesh.waitlistInterest} ({rishikesh.dateLabel})
                                        </option>
                                        <option value={udupi.waitlistInterest}>
                                            {udupi.waitlistInterest} ({udupi.dateLabel})
                                        </option>
                                        <option value="Online Weekend Intensives">Online Weekend Intensives</option>
                                        <option value="Either / Any Upcoming Cohort">Either / Any Upcoming Cohort</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-white/70 mb-1">Your Practice Background &amp; Intentions</label>
                                <textarea
                                    rows={3}
                                    value={formData.message}
                                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                                    placeholder="Tell us a little about your practice experience and what you hope to experience during this immersion..."
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:border-secondary"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={waitlistStatus === "submitting"}
                                className="w-full py-3.5 bg-secondary text-white font-bold uppercase tracking-widest text-xs rounded-xl hover:bg-primary transition-colors disabled:opacity-50 shadow-lg"
                            >
                                {waitlistStatus === "submitting" ? "Sending Request…" : "Register Interest for Next Cohort →"}
                            </button>
                        </form>
                    )}
                </div>
            </section>
        </main>
    );
}
