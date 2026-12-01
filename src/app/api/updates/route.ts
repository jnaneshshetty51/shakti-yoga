import { NextResponse } from 'next/server';
import { getPublishedUpdates } from '@/lib/site-updates';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-dynamic';

/** GET /api/updates — published "Recent updates" (website homepage news), for the mobile app. Public. */
export async function GET() {
    const updates = await getPublishedUpdates(30);
    return NextResponse.json(
        {
            updates: updates.map((u) => ({
                ...u,
                publishedAt: u.publishedAt ? u.publishedAt.toISOString() : null,
                url: `${SITE_URL}/updates/${u.slug}`,
            })),
        },
        { headers: { 'Cache-Control': 'public, max-age=60' } },
    );
}
