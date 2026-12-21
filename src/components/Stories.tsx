import Link from 'next/link';
import Image from 'next/image';
import { prisma } from '@/lib/prisma';

interface Testimonial {
    id: string;
    quote: string;
    author: string;
    location: string;
    type: string;
    image: string | null;
    video: string | null;
}

async function getTestimonials(): Promise<Testimonial[]> {
    try {
        const rows = await prisma.story.findMany({
            where: { status: 'PUBLISHED' },
            orderBy: { createdAt: 'desc' },
            take: 3,
            include: { user: { select: { name: true } } },
        });
        return rows.map((s) => ({
            id: s.id,
            quote: s.quote,
            author: s.user?.name ?? s.authorName,
            location: s.location ?? '',
            type: s.planType ?? 'Shakti Yoga',
            image: s.imageUrl,
            video: s.videoUrl,
        }));
    } catch {
        return [];
    }
}

export default async function Stories() {
    const testimonials = await getTestimonials();

    return (
        <section className="py-12 sm:py-20 px-4 sm:px-8 bg-background" aria-labelledby="parivarthan-stories-title">
            <div className="max-w-6xl mx-auto">
                <div className="text-center mb-10 sm:mb-14">
                    <span className="text-secondary font-sans text-xs font-bold uppercase tracking-[0.25em] block mb-3">
                        Parivarthan
                    </span>
                    <h2 id="parivarthan-stories-title" className="font-serif text-3xl md:text-4xl text-primary">
                        Stories of Transformation
                    </h2>
                    <p className="mt-3 font-sans text-sm sm:text-base text-text/70 max-w-2xl mx-auto">
                        Real journeys of pain relief, calm focus, and sustainable practice from our global Shakti Yoga community.
                    </p>
                </div>

                {testimonials.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
                        {testimonials.map((story) => (
                            <div key={story.id} className="bg-white p-6 sm:p-8 rounded-xl shadow-sm border border-primary/10 flex flex-col">
                                {story.video && (
                                    <div className="mb-4 aspect-video w-full rounded-lg overflow-hidden bg-black">
                                        <video
                                            key={story.video}
                                            src={story.video}
                                            poster={story.image || undefined}
                                            controls
                                            playsInline
                                            preload="metadata"
                                            className="w-full h-full object-cover"
                                            aria-label={`Transformation story video by ${story.author}`}
                                        >
                                            Your browser does not support HTML5 video.
                                        </video>
                                    </div>
                                )}
                                <div className="text-secondary text-3xl sm:text-4xl font-serif mb-2 sm:mb-4">&ldquo;</div>
                                <p className="font-sans text-text/80 italic mb-6 flex-grow text-sm sm:text-base">
                                    {story.quote}
                                </p>
                                <div className="mt-auto flex items-center gap-3">
                                    {story.image && (
                                        <span className="relative w-10 h-10 rounded-full overflow-hidden shrink-0 bg-accent/40">
                                            <Image src={story.image} alt={story.author} fill sizes="40px" className="object-cover" />
                                        </span>
                                    )}
                                    <div>
                                        <p className="font-serif font-bold text-primary">{story.author}</p>
                                        {story.location && (
                                            <p className="font-sans text-xs text-text/60 uppercase tracking-wider">{story.location}</p>
                                        )}
                                        {story.type && (
                                            <span className="inline-block mt-1 px-2 py-0.5 bg-accent text-secondary text-[10px] font-bold uppercase tracking-widest rounded">
                                                {story.type}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="max-w-2xl mx-auto rounded-2xl bg-white p-8 sm:p-10 text-center shadow-sm border border-primary/10">
                        <p className="font-sans text-sm sm:text-base text-text/75">
                            Explore healing journeys and transformation stories shared by Shakti Yoga practitioners.
                        </p>
                    </div>
                )}

                <div className="text-center mt-10 sm:mt-12">
                    <Link
                        href="/parivarthan"
                        className="inline-block text-primary font-sans font-bold uppercase tracking-widest text-sm hover:text-secondary transition-colors border-b border-primary hover:border-secondary pb-1"
                    >
                        Explore Parivarthan — Transformative Stories →
                    </Link>
                </div>
            </div>
        </section>
    );
}
