"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import VideoModal from "./VideoModal";

import { useAuth } from "@/context/AuthContext";
import TrialLink from "./TrialLink";

import type { HomePageContent } from "@/lib/cms";

export default function Hero({ content }: { content?: HomePageContent }) {
    const { user } = useAuth();
    const [isVideoOpen, setIsVideoOpen] = useState(false);
    const headline = content?.hero_headline || "Authentic Yoga & Personalized Therapy, Guided Live from India to the World";
    const subtext = content?.hero_subtext || "Daily live classes across global time zones + dedicated 1:1 clinical yoga therapy.";
    const heroImage = content?.hero_image || "/hero-swasthik.webp";
    const isDefaultHero = heroImage === "/hero-swasthik.webp";
    const badge = content?.hero_badge || "Live from India · Batches for US, UK, Europe & Asia · Direct teacher corrections";

    const isMember =
        user &&
        (user.role === "member_everyday" ||
            user.role === "member_starter" ||
            user.role === "member_therapy" ||
            user.role === "trial" ||
            user.role === "admin");

    return (
        <section className="relative min-h-[85vh] py-16 sm:py-20 w-full flex items-center justify-center text-center text-white overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-full -z-10">
                <Image
                    src={heroImage}
                    alt={isDefaultHero ? "Acharya Swasthik meditating on a rock above a river valley" : "Shakti Yoga Kendra"}
                    fill
                    // The default photo has the subject right of centre; anchor the
                    // crop on him so tall phone screens don't cut him off.
                    className={`object-cover ${isDefaultHero ? "object-[72%_50%]" : ""}`}
                    sizes="100vw"
                    priority
                    fetchPriority="high"
                />
                <div className="absolute top-0 left-0 w-full h-full bg-black/45"></div>
            </div>

            <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-col items-center gap-5 px-5 sm:gap-6 sm:px-8">
                <h1 className="w-full font-serif text-[2rem] font-bold leading-[1.15] tracking-wide drop-shadow-lg sm:text-4xl md:text-6xl md:leading-tight">
                    {headline}
                </h1>
                <p className="w-full max-w-2xl font-sans text-base font-light leading-relaxed tracking-wide drop-shadow-md text-white/90 sm:text-lg md:text-xl">
                    {subtext}
                </p>

                <div className="mt-2 flex w-full flex-col gap-3 sm:mt-4 sm:w-auto sm:flex-row sm:gap-4 items-center">
                    {isMember ? (
                        <Link
                            href={user.role === "admin" ? "/admin" : "/dashboard"}
                            className="w-full sm:w-auto text-center px-8 py-3.5 bg-secondary text-white font-bold uppercase tracking-widest text-sm rounded hover:bg-primary transition-colors shadow-lg"
                        >
                            {user.role === "admin" ? "Admin Portal" : "Go to Dashboard"}
                        </Link>
                    ) : (
                        <TrialLink
                            href="/trial"
                            className="w-full sm:w-auto text-center px-8 py-3.5 bg-secondary text-white font-bold uppercase tracking-widest text-sm rounded hover:bg-primary transition-colors shadow-lg"
                        >
                            Start Free Trial
                        </TrialLink>
                    )}
                    <Link
                        href="/yoga-therapy/start"
                        className="w-full sm:w-auto text-center px-8 py-3.5 bg-white hover:bg-accent text-text font-sans font-bold text-sm uppercase tracking-widest rounded transition-all transform hover:-translate-y-0.5 shadow-lg"
                    >
                        Book 1:1 Yoga Therapy
                    </Link>
                    <button
                        type="button"
                        onClick={() => setIsVideoOpen(true)}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3.5 bg-black/40 hover:bg-black/60 border border-white/30 text-white font-sans font-bold text-sm uppercase tracking-widest rounded backdrop-blur-sm transition-all transform hover:-translate-y-0.5 shadow-lg"
                        aria-label="Watch class preview video"
                    >
                        <span className="w-4 h-4 rounded-full bg-secondary flex items-center justify-center text-[10px] text-white">
                            ▶
                        </span>
                        Watch Preview
                    </button>
                </div>

                <div className="mt-4 max-w-full whitespace-normal rounded-2xl border border-white/20 bg-black/30 px-4 py-2.5 text-center text-[11px] font-light uppercase leading-relaxed tracking-wider backdrop-blur-sm sm:mt-8 sm:rounded-full sm:px-6 sm:text-sm">
                    {badge}
                </div>
            </div>

            <VideoModal
                isOpen={isVideoOpen}
                onClose={() => setIsVideoOpen(false)}
                videoSrc={content?.class_video || "/videos/practice-preview.webm"}
                title={content?.class_video_title ? `Class Preview — ${content.class_video_title}` : "Class Preview — Morning Vinyasa Flow"}
            />
        </section>
    );
}
