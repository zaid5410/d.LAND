import { describe, expect, it } from "vitest";
import { buildNavGroups, isCurrentItem, type NavGroup } from "@/lib/navigation";

// Ticket 27: the sidebar's groups and the current page (D23).

const titles = (groups: NavGroup[]) => groups.map((g) => g.title);
const labels = (groups: NavGroup[]) => groups.map((g) => g.items.map((i) => i.label));
const item = (groups: NavGroup[], key: string) => groups.flatMap((g) => g.items).find((i) => i.key === key);

describe("buildNavGroups", () => {
  it("gives a user the three groups, without Administration", () => {
    const groups = buildNavGroups(false);
    expect(titles(groups)).toEqual(["Portfolio", "Follow-up", "Reference"]);
    expect(labels(groups)).toEqual([["Overview", "By state", "Land register"], ["Action tracker"], ["Method and limits"]]);
    expect(JSON.stringify(groups)).not.toMatch(/Administration|Accounts|Parcels|Land by ministry|Content|Recent changes|\/admin/);
  });

  it("adds Administration, marked admins only, for an administrator", () => {
    const groups = buildNavGroups(true);
    expect(titles(groups)).toEqual(["Portfolio", "Follow-up", "Reference", "Administration"]);
    const admin = groups[3];
    expect(admin?.adminOnly).toBe(true);
    expect(admin?.items.map((i) => [i.label, i.href])).toEqual([
      ["Accounts", "/admin/users"],
      ["Parcels", "/admin/parcels"],
      ["Land by ministry", "/admin/ministries"],
      ["Content", "/admin/content"],
      ["Recent changes", "/admin/changes"],
    ]);
    expect(groups.slice(0, 3).every((g) => !g.adminOnly)).toBe(true);
  });

  it("links every item to its page", () => {
    expect(buildNavGroups(true).flatMap((g) => g.items.map((i) => i.href))).toEqual([
      "/",
      "/states",
      "/land",
      "/actions",
      "/method",
      "/admin/users",
      "/admin/parcels",
      "/admin/ministries",
      "/admin/content",
      "/admin/changes",
    ]);
  });

  it("shows no badges when the counts are unknown", () => {
    expect(buildNavGroups(true).flatMap((g) => g.items).every((i) => i.badge === null && i.badgeLabel === null)).toBe(true);
  });

  it("shows the parcel count on Land register", () => {
    const register = item(buildNavGroups(false, { parcels: 40, pendingAccounts: null }), "register");
    expect([register?.badge, register?.badgeLabel]).toEqual(["40", "40 parcels"]);
    const one = item(buildNavGroups(false, { parcels: 1, pendingAccounts: null }), "register");
    expect(one?.badgeLabel).toBe("1 parcel");
  });

  it("shows accounts waiting for activation on Accounts, only when there are some", () => {
    const accounts = item(buildNavGroups(true, { parcels: 40, pendingAccounts: 2 }), "accounts");
    expect([accounts?.badge, accounts?.badgeLabel]).toEqual(["2 pending", "2 pending activation"]);
    expect(item(buildNavGroups(true, { parcels: 40, pendingAccounts: 0 }), "accounts")?.badge).toBeNull();
  });

  it("never shows a pending count to a user who is not an administrator", () => {
    const groups = buildNavGroups(false, { parcels: 40, pendingAccounts: 3 });
    expect(JSON.stringify(groups)).not.toMatch(/pending/);
  });

  it("starts each badge's spoken text with the badge itself, so the link's name contains what is shown", () => {
    const items = buildNavGroups(true, { parcels: 40, pendingAccounts: 3 }).flatMap((g) => g.items);
    for (const i of items.filter((x) => x.badge !== null)) expect(i.badgeLabel?.startsWith(i.badge!)).toBe(true);
  });

  it("returns new objects each time, so one user's badges never reach another's", () => {
    const a = buildNavGroups(false, { parcels: 40, pendingAccounts: null });
    const b = buildNavGroups(false);
    expect(item(a, "register")?.badge).toBe("40");
    expect(item(b, "register")?.badge).toBeNull();
  });
});

describe("isCurrentItem", () => {
  const groups = buildNavGroups(true);
  const current = (pathname: string) => groups.flatMap((g) => g.items).filter((i) => isCurrentItem(i, pathname)).map((i) => i.key);

  it("marks exactly one item for each page in the sidebar", () => {
    expect(current("/")).toEqual(["overview"]);
    expect(current("/states")).toEqual(["states"]);
    expect(current("/land")).toEqual(["register"]);
    expect(current("/actions")).toEqual(["actions"]);
    expect(current("/method")).toEqual(["method"]);
    expect(current("/admin/users")).toEqual(["accounts"]);
    expect(current("/admin/ministries")).toEqual(["ministries"]);
    expect(current("/admin/content/banner.learning")).toEqual(["content"]);
    expect(current("/admin/parcels")).toEqual(["parcels"]);
    expect(current("/admin/changes")).toEqual(["changes"]);
  });

  it("marks Parcels on the Add form and a parcel's edit page (ticket 39)", () => {
    expect(current("/admin/parcels/new")).toEqual(["parcels"]);
    expect(current("/admin/parcels/DL-SEL-001/edit")).toEqual(["parcels"]);
  });

  it("marks Land register on a parcel's assessment and scenarios", () => {
    expect(current("/assessment/DL-SEL-001")).toEqual(["register"]);
    expect(current("/scenarios/DL-SEL-001")).toEqual(["register"]);
  });

  it("marks nothing on pages outside the sidebar, or on look-alike paths", () => {
    expect(current("/account/password")).toEqual([]);
    expect(current("/landing")).toEqual([]);
    expect(current("/methods")).toEqual([]);
    expect(current("/admin")).toEqual([]);
  });
});
