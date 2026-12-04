import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "../proxy";

// Ticket 21: the optimistic sign-in check in proxy.ts (ARCHITECTURE.md
// §10.6). It only looks for the cookie; requireUser() is the real check.

function request(path: string, init: { cookie?: string; headers?: Record<string, string>; method?: string } = {}): NextRequest {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  return new NextRequest(new URL(path, "https://dland.example"), { headers, method: init.method ?? "GET" });
}

describe("proxy", () => {
  it.each([
    ["/land", "/login?next=%2Fland"],
    ["/land?state=Selangor", "/login?next=%2Fland%3Fstate%3DSelangor"],
    ["/assessment/DL-SEL-001", "/login?next=%2Fassessment%2FDL-SEL-001"],
    ["/method", "/login?next=%2Fmethod"],
    ["/states?ministry=KPM", "/login?next=%2Fstates%3Fministry%3DKPM"],
    ["/no-such-page", "/login?next=%2Fno-such-page"],
    ["/", "/login"],
  ])("sends a signed-out request for %s to the sign-in page", (path, location) => {
    const response = proxy(request(path));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`https://dland.example${location}`);
  });

  it("also sends a signed-out form post (a Server Action) to the sign-in page", () => {
    const response = proxy(request("/actions", { method: "POST" }));
    expect(response.headers.get("location")).toBe("https://dland.example/login?next=%2Factions");
  });

  it.each(["/login", "/signup", "/pending"])("lets a signed-out request for %s through", (path) => {
    const response = proxy(request(path));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("lets a request with a session cookie through, without checking it", () => {
    const response = proxy(request("/land", { cookie: "dland_session=anything" }));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("is not fooled by a different cookie", () => {
    const response = proxy(request("/land", { cookie: "dland_session_old=x; session=y" }));
    expect(response.status).toBe(307);
  });

  it("passes the requested path to the page, replacing any value the browser sent", () => {
    const response = proxy(request("/land?q=kpm", { cookie: "dland_session=x", headers: { "x-dland-requested-path": "//evil.example" } }));
    expect(response.headers.get("x-middleware-request-x-dland-requested-path")).toBe("/land?q=kpm");
  });

  it("runs on every route except Next.js's static files and the favicon", () => {
    const [pattern] = config.matcher;
    const matches = (path: string) => new RegExp(`^${pattern!}$`).test(path);
    for (const path of ["/", "/land", "/login", "/actions", "/_next/data/x.json", "/favicon.ico.html"]) expect(matches(path), path).toBe(true);
    for (const path of ["/_next/static/chunks/app.js", "/_next/image", "/favicon.ico"]) expect(matches(path), path).toBe(false);
  });
});
