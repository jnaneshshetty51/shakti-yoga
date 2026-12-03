import { PrismaClient } from '@/generated/prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';
import { getCloudflareContext } from '@opennextjs/cloudflare';

// One client per D1 binding object. The binding only exists inside a request
// (or a cron/queue handler), so the client is created lazily on first use.
type D1Database = Extract<ConstructorParameters<typeof PrismaD1>[0], { prepare: unknown }>;
const clients = new WeakMap<D1Database, PrismaClient>();

// Node scripts (seed, tests) have no request context and can't load the
// Workers client: they hand in a Node client + the binding from wrangler's
// getPlatformProxy — see scripts/lib/db.ts.
let scriptDb: D1Database | undefined;
let scriptClient: PrismaClient | undefined;
export function useScriptDb(db: D1Database | undefined, nodeClient?: unknown) {
    scriptDb = db;
    scriptClient = nodeClient as PrismaClient | undefined;
}

export function getDb(): D1Database {
    return scriptDb ?? getCloudflareContext().env.DB;
}

function client(): PrismaClient {
    if (scriptClient) return scriptClient;
    const db = getDb();
    let c = clients.get(db);
    if (!c) {
        c = new PrismaClient({
            adapter: new PrismaD1(db),
            log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
        });
        clients.set(db, c);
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
