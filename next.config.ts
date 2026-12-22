import type { NextConfig } from "next";

import { getSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["*.vercel.run"],
  reactCompiler: true,
  poweredByHeader: false,
  compress: true,
  // Pin the workspace root so Next doesn't guess it from a parent lockfile.
  turbopack: {
    root: __dirname,
  },
  // Exclude CLI, local-dev, and non-Workers packages from server tracing so
  // Turbopack's WASM loader trace doesn't pull unused binaries past Workers' 64 MiB limit.
  outputFileTracingExcludes: {
    "/*": [
      "./node_modules/prisma/**/*",
      "./node_modules/@prisma/dev/**/*",
      "./node_modules/@electric-sql/**/*",
      "./node_modules/workerd/**/*",
      "./node_modules/miniflare/**/*",
      "./node_modules/wrangler/**/*",
      "./node_modules/better-sqlite3/**/*",
      "./node_modules/oxc-parser/**/*",
      "./node_modules/esbuild/**/*",
      "./node_modules/typescript/**/*",
      "./node_modules/tailwindcss/**/*",
      "./node_modules/elkjs/**/*",
      "./node_modules/@types/**/*",
      "./src/generated/prisma-node/**/*",
    ],
  },
  images: {
    // Serve AVIF first (≈30% smaller than WebP), fall back to WebP.
    formats: ["image/avif", "image/webp"],
    // Optimized variants are content-hashed and immutable — cache them hard.
    minimumCacheTTL: 2678400, // 31 days
    // Our source art is ≤1200px; generating 2048/3840 variants just wastes
    // CPU and bloats every srcSet. 1920 covers retina laptops.
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },
  async redirects() {
    return [
      {
        source: "/account-deletion",
        destination: "/delete-account",
        permanent: true,
      },
      {
        source: "/pricing",
        destination: "/programs",
        permanent: true,
      },
      {
        source: "/stories",
        destination: "/parivarthan",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: getSecurityHeaders(process.env.NODE_ENV !== "production"),
      },
    ];
  },
};

export default nextConfig;

// Gives `next dev` the Worker bindings (D1 etc.) from wrangler.jsonc.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// Wrangler keeps its local registry and logs under ~/Library/Preferences by
// default. Sandboxed dev shells can't write there (EPERM), which leaves the D1
// binding uninitialised and every page 500s — keep them inside the project.
if (process.env.NODE_ENV === "development") {
    const local = `${process.cwd()}/.wrangler`;
    process.env.WRANGLER_REGISTRY_PATH ||= `${local}/registry`;
    process.env.WRANGLER_LOG_PATH ||= `${local}/logs`;
    initOpenNextCloudflareForDev();
}
