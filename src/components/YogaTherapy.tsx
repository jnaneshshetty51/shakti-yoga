import Image from 'next/image';
import Link from 'next/link';
import { priceFor, formatPrice } from '@/lib/pricing';
import { resolvedPlans } from '@/lib/plans';
import { resolveRegion } from '@/lib/region';

export default async function YogaTherapy({ image = "/therapy.webp" }: { image?: string }) {
    const [region, PLANS] = await Promise.all([resolveRegion(), resolvedPlans()]);
    const p = priceFor(PLANS.therapy, region);
    const priceStr = `${formatPrice(p.amount, p.currency)}/mo`;
    return (
        <section id="therapy" className="py-12 sm:py-20 px-4 sm:px-8 bg-background">
            <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center gap-8 md:gap-12">
                <div className="flex-1 relative h-[260px] sm:h-[380px] md:h-[500px] w-full rounded-lg overflow-hidden shadow-xl">
                    <Image
                        src={image}
                        alt="Yoga Therapy Session"
                        fill
                        className="object-cover"
                        sizes="(min-width: 768px) 50vw, 100vw"
                        loading="lazy"
                    />
                </div>

                <div className="flex-1 w-full">
                    <div className="inline-block px-3 py-1 bg-secondary/10 text-secondary text-xs font-bold uppercase tracking-widest mb-4 rounded">
                        Personalized Healing
                    </div>
                    <h2 className="font-serif text-3xl md:text-4xl text-primary mb-4 sm:mb-6">1:1 Yoga Therapy</h2>
                    <p className="font-sans text-text/80 leading-relaxed mb-6 text-sm sm:text-base">
                        Our Yoga Therapy is not just about exercise; it's a holistic approach to healing.
                        We design personalized plans focusing on your specific health conditions,
                        whether it's chronic pain, anxiety, hormonal imbalances, or recovery from injury.
                    </p>

                    <ul className="space-y-3 sm:space-y-4 mb-8 font-sans text-text/80 text-sm sm:text-base">
                        <li className="flex items-center gap-3">
                            <span className="text-secondary">✦</span> Detailed health assessment
                        </li>
                        <li className="flex items-center gap-3">
                            <span className="text-secondary">✦</span> Customized asanas and pranayama
                        </li>
                        <li className="flex items-center gap-3">
                            <span className="text-secondary">✦</span> Continuous monitoring and adjustment
                        </li>
                    </ul>

                    <div className="flex flex-col sm:flex-row gap-4 w-full mb-8 sm:mb-10">
                        <Link href="/yoga-therapy/start" className="w-full sm:w-auto px-6 py-3.5 bg-primary text-white font-sans text-sm uppercase tracking-widest rounded hover:bg-secondary transition-colors text-center font-bold">
                            Book Therapy Plan ({priceStr})
                        </Link>
                        <Link href="/yoga-therapy/start" className="w-full sm:w-auto px-6 py-3.5 border border-primary text-primary font-sans text-sm uppercase tracking-widest rounded hover:bg-primary/5 transition-colors text-center font-bold">
                            Talk to Us First
                        </Link>
                    </div>

                    <div className="border-t border-primary/10 pt-6">
                        <p className="font-sans text-xs uppercase tracking-widest text-secondary mb-3">Yoga Therapy Begins With Understanding You</p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 font-sans text-xs sm:text-sm text-text/70">
                            <span>Assessment</span>
                            <span className="text-secondary">→</span>
                            <span>Consultation</span>
                            <span className="text-secondary">→</span>
                            <span>Personalized Recommendation</span>
                            <span className="text-secondary">→</span>
                            <span>Guided Sessions</span>
                            <span className="text-secondary">→</span>
                            <span>Progress</span>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
