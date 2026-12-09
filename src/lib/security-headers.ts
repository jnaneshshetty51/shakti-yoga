/**
 * Content-Security-Policy.
 * - Razorpay Checkout: script from checkout.razorpay.com, iframe + XHR to api.razorpay.com.
 * - MinIO images: any https host (and http on localhost for dev).
 * Google Meet links open as a top-level navigation in a new tab, so they need no
 * CSP allowance here.
 * 'unsafe-inline' on script-src is required by Next.js's inline bootstrap until
 * nonce-based CSP is wired up; frame-ancestors 'none' still blocks clickjacking.
 */
export function getSecurityHeaders(isDev: boolean) {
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

  return [
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-DNS-Prefetch-Control", value: "off" },
    // No in-app camera/mic/video (classes run on Google Meet, opened in a new tab).
    { key: "Permissions-Policy", value: "camera=(), microphone=(), display-capture=(), geolocation=(), payment=*" },
    ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
  ];
}
