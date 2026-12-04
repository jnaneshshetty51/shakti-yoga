/**
 * D1-specific query behaviour the app relies on (run: npx tsx scripts/test-d1-filters.ts).
 * Exits non-zero if any check fails.
 */
import { prisma } from '../src/lib/prisma';
import { withScriptDb } from './lib/db';
import { audienceArraysWith } from '../src/lib/content-audience';

const TITLE = 'd1 filter check';

async function main() {
    const mk = (audience: string[]) =>
        prisma.content.create({ data: { type: 'ARTICLE', title: TITLE, status: 'DRAFT', access: 'MEMBERSHIP_REQUIRED', tags: ['breath'], audience } as never });
    const open = await mk([]);
    const therapyOnly = await mk(['therapy']);
    const multi = await mk(['everyday', 'therapy']);
    // 150 rows for one tier: more ids than D1's 100 bound parameters.
    for (let i = 0; i < 150; i++) await mk(['family']);

    const visible = async (tier: string) => {
        const arrays = await audienceArraysWith(tier);
        return prisma.content.findMany({
            where: { title: TITLE, OR: [{ audience: { equals: [] } }, ...arrays.map((a) => ({ audience: { equals: a } }))] },
            select: { id: true },
        });
    };
    const therapy = (await visible('therapy')).map((r) => r.id).sort();
    const family = await visible('family');
    const ci = await prisma.user.findFirst({ where: { email: { equals: 'SUPERADMIN@ShaktiYoga.com' } }, select: { email: true } });
    const like = await prisma.user.count({ where: { name: { contains: 'ADMIN' } } });
    const r = {
        therapySeesOpenOwnAndMulti: JSON.stringify(therapy) === JSON.stringify([open.id, therapyOnly.id, multi.id].sort()),
        familyOver100: family.length === 151,
        emailNoCase: ci?.email ?? null,
        containsInsensitive: like,
        tagsType: Array.isArray((await prisma.content.findUnique({ where: { id: open.id } }))!.tags),
    };
    console.log(JSON.stringify(r));
    await prisma.content.deleteMany({ where: { title: TITLE } });
    const ok = r.therapySeesOpenOwnAndMulti && r.familyOver100 && r.emailNoCase !== null && r.containsInsensitive > 0 && r.tagsType;
    if (!ok) throw new Error('D1 filter check failed');
    console.log('D1 filter checks passed');
}
withScriptDb(main).catch((e) => { console.error(e); process.exit(1); });
