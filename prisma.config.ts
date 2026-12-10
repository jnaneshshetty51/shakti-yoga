import "dotenv/config";
import { defineConfig } from "prisma/config";

// CLI only (generate, migrate diff, studio). The app talks to D1 through the
// Worker binding — see src/lib/prisma.ts.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/d1", seed: "tsx prisma/seed.ts" },
  datasource: { url: process.env.DATABASE_URL ?? "file:./prisma/dev.sqlite" },
});
