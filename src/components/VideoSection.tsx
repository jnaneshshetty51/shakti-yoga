"use client";

import { useRef, useState } from "react";
import Link from "next/link";

/**
 * "Experience a Shakti Yoga Class" — a single featured class clip. The clip and
 * its title are editable in /admin → Pages → Homepage (Section Images & Video).
 */
export default function VideoSection({
    src = "/videos/practice-preview.webm",
    title = "Morning Vinyasa & Wake-Up Flow",
}: {
    src?: string;
    title?: string;
}) {
    const [isPlaying, setIsPlaying] = useState(false);
    const videoRef = useRef<HTMLVideoElement>(null);

    const play = () => {
        const v = videoRef.current;
        if (!v) return;
        v.play().catch(() => setIsPlaying(false));
    };

    return (
        <section className="py-16 sm:py-24 px-4 sm:px-8 bg-stone-900 text-white relative overflow-hidden">
            <div className="max-w-4xl mx-auto relative z-10">
                <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-12">
                    <p className="text-secondary text-xs font-bold uppercase tracking-widest mb-4">Class preview</p>
                    <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-bold text-white mb-4 leading-tight">
                        Experience a Shakti Yoga Class
                    </h2>
                    <p className="font-sans text-white/80 text-base sm:text-lg leading-relaxed">
                        Step onto the mat with our teachers — breath-led pacing, clear cues and traditional alignment.
                    </p>
                </div>

                <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl">
                    <video
                        ref={videoRef}
                        key={src}
                        src={src}
                        playsInline
                        controls
                        preload="metadata"
                        onPlay={() => setIsPlaying(true)}
                        onPause={() => setIsPlaying(false)}
                        onEnded={() => setIsPlaying(false)}
                        className="w-full h-full object-cover"
                        aria-label={title}
                    />
                    {!isPlaying && (
                        <button
                            onClick={play}
                            className="absolute inset-0 m-auto w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-secondary/90 hover:bg-secondary text-white flex items-center justify-center shadow-xl transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                            aria-label={`Play: ${title}`}
                        >
                            <svg className="w-8 h-8 ml-1 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M8 5v14l11-7z" />
                            </svg>
                        </button>
                    )}
                </div>

                <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <p className="font-serif text-lg text-white">{title}</p>
                    <Link
                        href="/trial"
                        className="inline-block text-center px-6 py-3 bg-secondary hover:bg-primary text-white font-bold uppercase tracking-widest text-xs rounded transition-colors"
                    >
                        Join a live class free →
                    </Link>
                </div>

                <p className="mt-10 text-center pt-8 border-t border-white/10 text-xs sm:text-sm text-white/60 font-sans">
                    All regular classes are held live via Google Meet with two-way teacher interaction and postural corrections.
                </p>
            </div>
        </section>
    );
}
