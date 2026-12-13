import type { PrismaD1 } from '@prisma/adapter-d1';
import { getCloudflareContext } from '@opennextjs/cloudflare';

export type AppDatabase = Extract<ConstructorParameters<typeof PrismaD1>[0], { prepare: unknown }>;

let scriptDb: AppDatabase | undefined;
export function setScriptBinding(db?: AppDatabase) {
    scriptDb = db;
}

export function getDb(): AppDatabase {
    return scriptDb ?? getCloudflareContext().env.DB;
}
