import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { FALLBACK_FAQS } from '@/lib/faq-defaults';

export async function GET() {
    try {
        const faqs = await prisma.fAQ.findMany({
            where: { status: 'PUBLISHED' },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
        });

        return NextResponse.json(faqs.length > 0 ? faqs : FALLBACK_FAQS);
    } catch (error) {
        console.error('Error fetching FAQs:', error);
        return NextResponse.json(FALLBACK_FAQS);
    }
}
