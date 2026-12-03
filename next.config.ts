import type { NextConfig } from "next";

/**
 * Content-Security-Policy.
 * - Razorpay Checkout: script from checkout.razorpay.com, iframe + XHR to api.razorpay.com.
 * - MinIO images: any https host (and http on localhost for dev).
 * Google Meet links open as a top-level navigation in a new tab, so they need no
 * CSP allowance here.
 * 'unsafe-inline' on script-src is required by Next.js's inline bootstrap until
 * nonce-based CSP is wired up; frame-ancestors 'none' still blocks clickjacking.
 */
const isDev = process.env.NODE_ENV !== "production";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://checkout.razorpay.com`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https:${isDev ? " http://localhost:*" : ""}`,
  "font-src 'self' data:",
  `connect-src 'self' https://api.razorpay.com https://*.razorpay.com${isDev ? " http://localhost:* ws://localhost:*" : ""}`,
  "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://www.instagram.com https://instagram.com",
  "media-src 'self' blob: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  // No in-app camera/mic/video (classes run on Google Meet, opened in a new tab).
  { key: "Permissions-Policy", value: "camera=(), microphone=(), display-capture=(), geolocation=(), payment=*" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const nextConfig: NextConfig = {
  reactCompiler: true,
  poweredByHeader: false,
  compress: true,
  // Pin the workspace root so Next doesn't guess it from a parent lockfile.
  turbopack: {
    root: __dirname,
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
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;

// Gives `next dev` the Worker bindings (D1 etc.) from wrangler.jsonc.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
initOpenNextCloudflareForDev();
