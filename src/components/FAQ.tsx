import { prisma } from "@/lib/prisma";
import { FALLBACK_FAQS } from "@/lib/faq-defaults";

async function getFaqs(): Promise<{ question: string; answer: string }[]> {
    try {
        const rows = await prisma.fAQ.findMany({
            where: { status: "PUBLISHED" },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            select: { question: true, answer: true },
        });
        return rows.length > 0 ? rows : FALLBACK_FAQS;
    } catch {
        return FALLBACK_FAQS;
    }
}

export default async function FAQ() {
    const faqs = await getFaqs();

    return (
        <section className="py-12 sm:py-20 px-4 sm:px-8 bg-background">
            <div className="max-w-3xl mx-auto">
                <h2 className="font-serif text-3xl md:text-4xl text-primary text-center mb-8 sm:mb-12">Frequently Asked Questions</h2>

                <div className="space-y-4 sm:space-y-6">
                    {faqs.map((faq, index) => (
                        <div key={index} className="border-b border-primary/10 pb-4 sm:pb-6">
                            <h3 className="font-serif text-base sm:text-lg text-text font-bold mb-2">{faq.question}</h3>
                            <p className="font-sans text-xs sm:text-sm text-text/70 leading-relaxed">{faq.answer}</p>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}
