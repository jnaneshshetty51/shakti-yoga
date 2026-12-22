"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";

export interface ParivarthanStory {
    id: string;
    name: string;
    location: string;
    plan: string;
    quote: string;
    content: string;
    rating: number;
    imageUrl: string | null;
    videoUrl: string | null;
}

const CATEGORIES = ["All", "Everyday Yoga", "Therapy", "NRI"] as const;

export default function ParivarthanClient({ stories }: { stories: ParivarthanStory[] }) {
    const [filter, setFilter] = useState<string>("All");

    const filteredStories = useMemo(() => {
        if (filter === "All") return stories;
        return stories.filter((story) => {
            const p = story.plan.toLowerCase();
            if (filter === "NRI") return p.includes("nri");
            if (filter === "Therapy") return p.includes("therapy");
            if (filter === "Everyday Yoga") return p.includes("everyday");
            return true;
        });
    }, [stories, filter]);

    return (
        <main className="min-h-screen bg-gray-50">
            {/* Hero Section */}
            <section className="bg-primary text-white py-20 px-4">
                <div className="max-w-4xl mx-auto text-center">
                    <span className="text-secondary text-xs font-bold uppercase tracking-[0.25em] block mb-3">
                        Parivarthan
                    </span>
                    <h1 className="font-serif text-4xl md:text-5xl mb-6">Transformative Stories</h1>
                    <p className="text-lg md:text-xl text-white/80 max-w-2xl mx-auto">
                        Real journeys from our community members who have found healing, balance, and strength through Shakti Yoga.
                    </p>
                </div>
            </section>

            {/* Filter Section */}
            <section className="py-10 px-4 sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm border-b border-gray-200">
                <div className="max-w-6xl mx-auto flex flex-wrap justify-center gap-3 sm:gap-4">
                    {CATEGORIES.map((cat) => (
                        <button
                            key={cat}
                            onClick={() => setFilter(cat)}
                            className={`px-6 py-2 rounded-full text-sm font-bold uppercase tracking-widest transition-all ${
                                filter === cat
                                    ? "bg-secondary text-white shadow-md transform scale-105"
                                    : "bg-white text-gray-600 border border-gray-200 hover:border-secondary hover:text-secondary"
                            }`}
                        >
                            {cat}
                        </button>
                    ))}
                </div>
            </section>

            {/* Stories Grid */}
            <section className="py-12 px-4 pb-24">
                <div className="max-w-6xl mx-auto">
                    {filteredStories.length === 0 ? (
                        <div className="max-w-xl mx-auto text-center py-16 px-6 bg-white rounded-2xl border border-gray-100 shadow-sm">
                            <p className="font-serif text-2xl text-primary mb-3">
                                {stories.length === 0 ? "Stories arriving soon" : "No stories in this category yet"}
                            </p>
                            <p className="text-sm text-gray-600 mb-6">
                                {stories.length === 0
                                    ? "We are curating transformation journeys shared by Shakti Yoga practitioners. Check back soon or experience a session yourself."
                                    : "Try viewing all stories or explore another category above."}
                            </p>
                            {filter !== "All" && (
                                <button
                                    type="button"
                                    onClick={() => setFilter("All")}
                                    className="px-6 py-2.5 rounded-full bg-primary text-white text-xs font-bold uppercase tracking-widest hover:bg-primary/90 transition-colors"
                                >
                                    Show All Stories
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                            {filteredStories.map((story) => (
                                <article
                                    key={story.id}
                                    className="bg-white p-8 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow flex flex-col"
                                >
                                    <div className="flex justify-between items-start mb-6 gap-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="relative w-12 h-12 rounded-full bg-accent/30 overflow-hidden shrink-0 flex items-center justify-center text-secondary font-serif text-lg">
                                                {story.imageUrl ? (
                                                    <Image
                                                        src={story.imageUrl}
                                                        alt={story.name}
                                                        fill
                                                        sizes="48px"
                                                        className="object-cover"
                                                    />
                                                ) : (
                                                    story.name.charAt(0)
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <h2 className="font-serif text-xl text-gray-800 truncate">{story.name}</h2>
                                                {story.location && (
                                                    <p className="text-xs text-gray-500 uppercase tracking-widest truncate">
                                                        {story.location}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                        {story.plan && (
                                            <span className="px-2.5 py-1 bg-accent/20 text-secondary text-[10px] font-bold uppercase tracking-widest rounded shrink-0">
                                                {story.plan}
                                            </span>
                                        )}
                                    </div>

                                    {story.videoUrl && (
                                        <div className="mb-5 aspect-video w-full rounded-lg overflow-hidden bg-black border border-gray-100">
                                            <video
                                                key={story.videoUrl}
                                                src={story.videoUrl}
                                                poster={story.imageUrl || undefined}
                                                controls
                                                playsInline
                                                preload="metadata"
                                                className="w-full h-full object-cover"
                                                aria-label={`Transformation story video by ${story.name}`}
                                            >
                                                Your browser does not support HTML5 video.
                                            </video>
                                        </div>
                                    )}

                                    <div className="mb-6 flex-grow">
                                        <div className="text-secondary text-4xl font-serif leading-none mb-2">&ldquo;</div>
                                        <p className="text-gray-700 italic relative z-10 pl-4">{story.quote}</p>
                                    </div>

                                    {story.content && (
                                        <div className="bg-gray-50 p-4 rounded text-sm text-gray-600 mb-6 border-l-2 border-primary/30 whitespace-pre-line">
                                            <p>{story.content}</p>
                                        </div>
                                    )}

                                    <div className="mt-auto pt-6 border-t border-gray-100 flex items-center gap-1" aria-label={`${story.rating} out of 5 stars`}>
                                        {[...Array(5)].map((_, i) => (
                                            <span
                                                key={i}
                                                className={`text-lg ${i < story.rating ? "text-yellow-400" : "text-gray-200"}`}
                                            >
                                                ★
                                            </span>
                                        ))}
                                    </div>
                                </article>
                            ))}
                        </div>
                    )}
                </div>
            </section>

            {/* CTA Section */}
            <section className="bg-accent/20 py-20 px-4 text-center">
                <h2 className="font-serif text-3xl text-primary mb-6">Start Your Own Parivarthan</h2>
                <p className="text-text/70 mb-8 max-w-xl mx-auto">
                    Whether you&apos;re looking for daily balance or specialized healing, we have a path for you.
                </p>
                <div className="flex flex-col sm:flex-row justify-center gap-4">
                    <Link
                        href="/trial"
                        className="px-8 py-3 bg-secondary text-white font-bold uppercase tracking-widest rounded hover:bg-primary transition-colors shadow-lg"
                    >
                        Start Free Trial
                    </Link>
                    <Link
                        href="/yoga-therapy/start"
                        className="px-8 py-3 border border-secondary text-secondary font-bold uppercase tracking-widest rounded hover:bg-secondary/10 transition-colors"
                    >
                        Explore Therapy
                    </Link>
                </div>
            </section>
        </main>
    );
}
