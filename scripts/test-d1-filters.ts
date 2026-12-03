/**
 * D1-specific query behaviour the app relies on (run: npx tsx scripts/test-d1-filters.ts).
 * Exits non-zero if any check fails.
 */
import { prisma } from '../src/lib/prisma';
import { withScriptDb } from './lib/db';
import { contentIdsWithListValue } from '../src/lib/content-audience';
async function main() {
    const c = await prisma.content.create({ data: { type: 'ARTICLE', title: 'filter check', status: 'DRAFT', tags: ['breath', 'sleep'], audience: [] } as never });
    const d = await prisma.content.create({ data: { type: 'ARTICLE', title: 'filter check 2', status: 'DRAFT', tags: ['breathwork'], audience: ['therapy'] } as never });
    const has = await prisma.content.findMany({ where: { id: { in: [c.id, d.id] }, id: { in: await contentIdsWithListValue('tags', 'breath') } }, select: { id: true } });
    const empty = await prisma.content.findMany({ where: { id: { in: [c.id, d.id] }, audience: { equals: [] } }, select: { id: true } });
    const tier = await prisma.content.findMany({ where: { id: { in: [c.id, d.id] }, id: { in: await contentIdsWithListValue('audience', 'therapy') } }, select: { id: true } });
    const ci = await prisma.user.findFirst({ where: { email: { equals: 'SUPERADMIN@ShaktiYoga.com' } }, select: { email: true } });
    const like = await prisma.user.count({ where: { name: { contains: 'ADMIN' } } });
    const r = {
        tagExactOnly: has.length === 1 && has[0].id === c.id,
        emptyAudience: empty.length === 1 && empty[0].id === c.id,
        tierMatch: tier.length === 1 && tier[0].id === d.id,
        emailNoCase: ci?.email ?? null,
        containsInsensitive: like,
        tagsType: Array.isArray((await prisma.content.findUnique({ where: { id: c.id } }))!.tags),
    };
    console.log(JSON.stringify(r));
    await prisma.content.deleteMany({ where: { id: { in: [c.id, d.id] } } });
    const ok = r.tagExactOnly && r.emptyAudience && r.tierMatch && r.emailNoCase !== null && r.containsInsensitive > 0 && r.tagsType;
    if (!ok) throw new Error('D1 filter check failed');
    console.log('D1 filter checks passed');
}
withScriptDb(main).catch((e) => { console.error(e); process.exit(1); });
