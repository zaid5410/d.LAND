import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isCurrentItem } from "@/lib/nav-current";
import { buildNavGroups, type NavGroup } from "@/lib/navigation";

// The side navigation's groups (ticket 27, D23; ARCHITECTURE.md §10.2).

const COUNTS = { parcels: 40, pendingAccounts: 2 };
const titles = (groups: NavGroup[]) => groups.map((g) => g.title);
const labels = (groups: NavGroup[]) => groups.map((g) => [g.title, g.items.map((i) => i.label)]);

describe("buildNavGroups", () => {
  it("gives a user the three groups, in order, and no Administration group", () => {
    const groups = buildNavGroups({ isAdmin: false, counts: { parcels: 40, pendingAccounts: null } });
    expect(labels(groups)).toEqual([
      ["Portfolio", ["Overview", "By state", "Land register"]],
      ["Follow-up", ["Action tracker"]],
      ["Reference", ["Method and limits"]],
    ]);
    expect(JSON.stringify(groups)).not.toMatch(/\/admin|Administration|Accounts|Land by ministry/);
  });

  it("adds the Administration group, marked admins only, for an administrator", () => {
    const groups = buildNavGroups({ isAdmin: true, counts: COUNTS });
    expect(titles(groups)).toEqual(["Portfolio", "Follow-up", "Reference", "Administration"]);
    const admin = groups[3]!;
    expect(admin.adminOnly).toBe(true);
    expect(admin.items.map((i) => [i.label, i.href])).toEqual([
      ["Accounts", "/admin/users"],
      ["Land by ministry", "/admin/ministries"],
    ]);
    expect(groups.slice(0, 3).every((g) => !g.adminOnly)).toBe(true);
  });

  it("never gives a non-admin the Administration group, whatever the counts say", () => {
    const groups = buildNavGroups({ isAdmin: false, counts: COUNTS });
    expect(titles(groups)).not.toContain("Administration");
  });

  it("shows the parcel count beside the land register, read as parcels", () => {
    const register = buildNavGroups({ isAdmin: false, counts: COUNTS })[0]!.items[2]!;
    expect(register.count).toEqual({ value: 40, unit: "parcels", unitVisible: false });
    const one = buildNavGroups({ isAdmin: false, counts: { parcels: 1, pendingAccounts: null } })[0]!.items[2]!;
    expect(one.count?.unit).toBe("parcel");
    const unknown = buildNavGroups({ isAdmin: false, counts: { parcels: null, pendingAccounts: null } })[0]!.items[2]!;
    expect(unknown.count).toBeUndefined();
  });

  it("shows pending accounts only while there are some", () => {
    const accounts = (pendingAccounts: number | null) =>
      buildNavGroups({ isAdmin: true, counts: { parcels: 40, pendingAccounts } })[3]!.items[0]!;
    expect(accounts(2).count).toEqual({ value: 2, unit: "pending", unitVisible: true });
    expect(accounts(0).count).toBeUndefined();
    expect(accounts(null).count).toBeUndefined();
  });

  it("uses the canvas's wording, without banned words", () => {
    const text = JSON.stringify(buildNavGroups({ isAdmin: true, counts: COUNTS }));
    expect(text).not.toMatch(/approved|recommended action|savings|\blive\b/i);
  });
});

describe("isCurrentItem", () => {
  const items = Object.fromEntries(
    buildNavGroups({ isAdmin: true, counts: COUNTS })
      .flatMap((g) => g.items)
      .map((i) => [i.label, i]),
  );
  const current = (pathname: string) =>
    Object.values(items)
      .filter((i) => isCurrentItem(i, pathname))
      .map((i) => i.label);

  it("marks exactly one item for each page in the navigation", () => {
    expect(current("/")).toEqual(["Overview"]);
    expect(current("/states")).toEqual(["By state"]);
    expect(current("/land")).toEqual(["Land register"]);
    expect(current("/actions")).toEqual(["Action tracker"]);
    expect(current("/method")).toEqual(["Method and limits"]);
    expect(current("/admin/users")).toEqual(["Accounts"]);
    expect(current("/admin/ministries")).toEqual(["Land by ministry"]);
  });

  it("keeps the land register current on a parcel's assessment and scenarios", () => {
    expect(current("/assessment/DL-SEL-001")).toEqual(["Land register"]);
    expect(current("/scenarios/DL-SEL-001")).toEqual(["Land register"]);
  });

  it("does not match a path that only starts with the same letters", () => {
    expect(current("/landing")).toEqual([]);
    expect(current("/statesx")).toEqual([]);
    expect(current("/account/password")).toEqual([]);
    expect(current("/find")).toEqual([]);
  });
});

describe("client code", () => {
  // The Administration group must only reach administrators (ticket 27), so
  // the item list is built on the server. A client module may import
  // lib/navigation.ts for its types only, which are erased.
  const roots = ["app", "components"];
  const files = roots.flatMap((root) =>
    readdirSync(path.join(process.cwd(), root), { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => path.join(root, f)),
  );
  const clientFiles = files.filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));

  it("finds the client components", () => {
    expect(clientFiles).toEqual(expect.arrayContaining([path.join("components", "layout", "top-bar.tsx")]));
  });

  it.each(clientFiles)("%s imports lib/navigation for types only", (file) => {
    const source = readFileSync(file, "utf8");
    const imports = source.match(/^import[^;]*from\s+["']@\/lib\/navigation["'];?$/gm) ?? [];
    for (const line of imports) expect(line).toMatch(/^import type /);
  });

  it("has no shell component, which every page loads, that names an admin page", () => {
    // Admin screens' own components are loaded only on admin pages.
    for (const file of clientFiles.filter((f) => f.startsWith(path.join("components", "layout")) || f.startsWith("app"))) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/\/admin\/(users|ministries)|Land by ministry/);
    }
  });
});
