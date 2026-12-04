import { describe, expect, it } from "vitest";
import { isPublicPath, loginPath, PUBLIC_PATHS, safeNextPath, SESSION_COOKIE, SESSION_TTL_MS } from "../lib/auth/routes";

// Ticket 21: which routes are public, and where sign-in may send the user
// afterwards (ARCHITECTURE.md §10.6). `next` must never redirect away.

describe("public routes", () => {
  it("are exactly /login, /signup and /pending", () => {
    expect(PUBLIC_PATHS).toEqual(["/login", "/signup", "/pending"]);
    for (const path of PUBLIC_PATHS) expect(isPublicPath(path)).toBe(true);
  });

  it.each(["/", "/land", "/login/x", "/loginx", "/LOGIN", "/method", "/actions", "/states", "/admin/users", "/admin/ministries"])("%s is not public", (path) => {
    expect(isPublicPath(path)).toBe(false);
  });

  it("uses the dland_session cookie for 12 hours", () => {
    expect(SESSION_COOKIE).toBe("dland_session");
    expect(SESSION_TTL_MS).toBe(12 * 60 * 60 * 1000);
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/land", "/land"],
    ["/land?state=Selangor&q=kpm", "/land?state=Selangor&q=kpm"],
    ["/assessment/DL-SEL-001#gate-1", "/assessment/DL-SEL-001#gate-1"],
    ["/", "/"],
  ])("follows the path on this site %s", (value, expected) => {
    expect(safeNextPath(value)).toBe(expected);
  });

  it.each([
    ["an absolute URL", "https://evil.example/land"],
    ["a protocol-relative URL", "//evil.example/land"],
    ["a backslash that browsers read as a slash", "/\\evil.example"],
    ["a tab inside the slashes", "/\t/evil.example"],
    ["a new line", "/land\n"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a relative path", "land"],
    ["an empty value", ""],
    ["a very long value", `/${"a".repeat(3000)}`],
    ["the sign-in page itself", "/login?next=/land"],
    ["the sign-up page", "/signup"],
    ["the pending page", "/pending"],
  ])("refuses %s and goes to /", (_label, value) => {
    expect(safeNextPath(value)).toBe("/");
  });

  it.each([undefined, null, 42, ["/land"], { path: "/land" }])("refuses the non-string %j", (value) => {
    expect(safeNextPath(value)).toBe("/");
  });

  it("normalises dot segments, so they cannot step outside the site", () => {
    expect(safeNextPath("/land/../actions")).toBe("/actions");
    expect(safeNextPath("/../../evil.example")).toBe("/evil.example");
  });
});

describe("loginPath", () => {
  it("adds next, encoded, for any page but the home page", () => {
    expect(loginPath("/land?state=Selangor")).toBe("/login?next=%2Fland%3Fstate%3DSelangor");
    expect(loginPath("/")).toBe("/login");
    expect(loginPath()).toBe("/login");
  });

  it("drops a next that is not a path on this site", () => {
    expect(loginPath("//evil.example")).toBe("/login");
  });
});
