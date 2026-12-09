import { describe, expect, it } from "vitest";
import { DOWNLOAD_CSP, UPLOAD_BODY_LIMIT_BYTES } from "../lib/documents";
import nextConfig from "../next.config";

// ARCHITECTURE.md §16: a Content Security Policy based on default-src 'self'
// is sent with every response, alongside the existing security headers.

async function headersFor(path: string): Promise<Record<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? [];
  const rule = rules.find((r) => r.source === "/:path*");
  expect(rule, `a header rule covering ${path}`).toBeDefined();
  return Object.fromEntries(rule!.headers.map((h) => [h.key, h.value]));
}

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...values]) => [name!, values]),
  );
}

describe("security headers", () => {
  it("keeps the existing headers", async () => {
    const headers = await headersFor("/");
    expect(headers).toMatchObject({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "X-Robots-Tag": "noindex, nofollow",
    });
  });

  it("sends a Content Security Policy with default-src 'self'", async () => {
    const policy = directives((await headersFor("/"))["Content-Security-Policy"] ?? "");
    expect(policy.get("default-src")).toEqual(["'self'"]);
    expect(policy.get("object-src")).toEqual(["'none'"]);
    expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
    expect(policy.get("base-uri")).toEqual(["'self'"]);
    expect(policy.get("form-action")).toEqual(["'self'"]);
  });

  it("allows no origin other than the app's own", async () => {
    const policy = directives((await headersFor("/"))["Content-Security-Policy"] ?? "");
    for (const [name, values] of policy) {
      for (const value of values) {
        // Only keywords ('self', 'none', 'unsafe-inline', ...) and the data:/blob:
        // schemes for images; never a host, a wildcard or http(s):.
        expect(value, `${name} ${value}`).toMatch(/^('[a-z-]+'|data:|blob:)$/);
      }
    }
    expect(policy.get("connect-src")).toEqual(["'self'"]);
  });

  it("does not allow eval outside development", async () => {
    const policy = (await headersFor("/"))["Content-Security-Policy"] ?? "";
    expect(process.env.NODE_ENV).not.toBe("development");
    expect(policy).not.toContain("'unsafe-eval'");
  });
});

describe("document downloads (ticket 42)", () => {
  it("get a sandbox CSP that allows nothing, listed after the site-wide rule so it wins", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const site = rules.findIndex((r) => r.source === "/:path*");
    const downloads = rules.findIndex((r) => r.source === "/documents/:path*");
    expect(downloads).toBeGreaterThan(site);
    const headers = Object.fromEntries(rules[downloads]!.headers.map((h) => [h.key, h.value]));
    expect(headers["Content-Security-Policy"]).toBe(DOWNLOAD_CSP);
    expect(headers["Cache-Control"]).toBe("private, no-store");
    const policy = directives(DOWNLOAD_CSP);
    expect(policy.get("sandbox")).toEqual([]);
    expect(policy.get("default-src")).toEqual(["'none'"]);
  });

  it("raise the Server Action body limit to one 4 MB file and its form, under Vercel's 4.5 MB", () => {
    expect(nextConfig.experimental?.serverActions?.bodySizeLimit).toBe(UPLOAD_BODY_LIMIT_BYTES);
  });
});
