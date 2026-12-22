import { setScriptBinding, type AppDatabase } from './d1';
export { getDb } from './d1';
import { PrismaClient } from '@/generated/prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';
import { getCloudflareContext } from '@opennextjs/cloudflare';

// OpenNext creates a fresh context per dispatch. The D1 binding can outlive
// a request, but Prisma query batching and in-flight promises must not.
const clients = new WeakMap<ReturnType<typeof getCloudflareContext>, PrismaClient>();

// Node scripts (seed, tests) have no request context and can't load the
// Workers client: they hand in a Node client + the binding from wrangler's
// getPlatformProxy — see scripts/lib/db.ts.

let scriptClient: PrismaClient | undefined;
export function useScriptDb(db: AppDatabase | undefined, nodeClient?: unknown) {
    setScriptBinding(db);
    scriptClient = nodeClient as PrismaClient | undefined;
}

function client(): PrismaClient {
    if (scriptClient) return scriptClient;
    const context = getCloudflareContext();
    let c = clients.get(context);
    if (!c) {
        c = new PrismaClient({
            adapter: new PrismaD1(context.env.DB),
            log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
        });
        clients.set(context, c);
    }
    return c;
}

// Keeps `import { prisma } from '@/lib/prisma'` working everywhere.
export const prisma = new Proxy({} as PrismaClient, {
    get(_, prop) {
        const c = client();
        const v = Reflect.get(c, prop, c);
        return typeof v === 'function' ? v.bind(c) : v;
    },
});
