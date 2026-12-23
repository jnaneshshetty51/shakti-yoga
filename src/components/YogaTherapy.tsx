import Image from 'next/image';
import { priceFor, formatPrice } from '@/lib/pricing';
import { resolvedPlans } from '@/lib/plans';
import { resolveRegion } from '@/lib/region';
import TherapyJourneyActions from '@/components/TherapyJourneyActions';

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

                    <TherapyJourneyActions priceStr={priceStr} />

                    <div className="border-t border-primary/10 pt-6 mt-8 sm:mt-10">
                        <p className="font-sans text-xs uppercase tracking-widest text-secondary mb-3">Your 1:1 Therapy Journey</p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 font-sans text-xs sm:text-sm text-text/70">
                            <span>Free Account</span>
                            <span className="text-secondary">→</span>
                            <span>5-Min Assessment or 15-Min Call</span>
                            <span className="text-secondary">→</span>
                            <span>Plan Recommendation</span>
                            <span className="text-secondary">→</span>
                            <span>60-Min Initial Consultation (on Confirmation)</span>
                            <span className="text-secondary">→</span>
                            <span>Guided Sessions</span>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
