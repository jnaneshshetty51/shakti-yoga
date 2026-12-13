/**
 * Give a Node script the local D1 database (the same one `next dev` and
 * `wrangler d1 ... --local` use). Call before any prisma query:
 *   const db = await connectScriptDb(); try { ... } finally { await db.close(); }
 * Production data is changed through the deployed Worker or
 * `wrangler d1 execute --remote`, never from these scripts.
 */
import { getPlatformProxy } from 'wrangler';
import { PrismaD1 } from '@prisma/adapter-d1';
import { PrismaClient } from '../../src/generated/prisma-node/client';
import { useScriptDb } from '../../src/lib/prisma';

export async function connectScriptDb() {
    const proxy = await getPlatformProxy<CloudflareEnv>();
    const client = new PrismaClient({ adapter: new PrismaD1(proxy.env.DB) });
    useScriptDb(proxy.env.DB, client);
    return {
        close: async () => {
            await client.$disconnect();
            useScriptDb(undefined);
            await proxy.dispose();
        },
    };
}

/** Run a script's main() against the local D1, closing it afterwards. */
export async function withScriptDb<T>(main: () => Promise<T>): Promise<T> {
    const db = await connectScriptDb();
    try {
        return await main();
    } finally {
        await db.close();
    }
}
