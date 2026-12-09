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
//   (for example on the state map).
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

// Downloads of stored documents (ticket 42, §10.9): a sandbox that allows
// nothing, so a file can never run as part of the app. The route handler sends
// the same value (DOWNLOAD_CSP in lib/documents.ts; a unit test checks they
// match). Listed after the site-wide rule, so for /documents/* it is the one
// that applies: when two rules set the same header, the last one wins.
const downloadContentSecurityPolicy = "sandbox; default-src 'none'";

// Uploads go through a Server Action (ticket 42). Next.js caps an action's
// request body at 1 MB; a document may be 4 MB (MAX_DOCUMENT_BYTES), so the
// cap is one file at the limit plus 256 KB for the form around it
// (UPLOAD_BODY_LIMIT_BYTES, 4,456,448 bytes), still under the 4.5 MB request
// body limit of a Vercel function. lib/documents.ts holds the same numbers; a
// unit test checks they match.
const serverActionBodyLimit = 4_456_448;

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: serverActionBodyLimit,
    },
  },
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
      {
        source: "/documents/:path*",
        headers: [
          { key: "Content-Security-Policy", value: downloadContentSecurityPolicy },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
