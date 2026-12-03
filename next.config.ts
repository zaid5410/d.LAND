import type { NextConfig } from "next";

// Content Security Policy (ARCHITECTURE.md §16). Everything is served from the
// app's own origin: no third-party scripts, styles, fonts, images or requests.
//
// - script-src allows 'unsafe-inline' because Next.js streams the page's data
//   to the browser in inline <script> tags. The alternative, a nonce per
//   request, needs a proxy and stops /method from being prerendered; the
//   owner chose this policy on 3 Dec 2026 (ticket 13). No origin other than
//   'self' can supply a script, and the app renders no user-supplied HTML.
// - style-src allows 'unsafe-inline' for the style attributes React renders
//   (for example on the schematic map).
// - 'unsafe-eval' is added in development only: React uses eval there to
//   rebuild server error stacks. Production does not need it.
const isDev = process.env.NODE_ENV === "development";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
