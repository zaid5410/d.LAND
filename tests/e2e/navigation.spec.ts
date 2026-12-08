import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { findParcelHref, findParcels } from "@/lib/find-parcel";
import { PARCEL_COUNT, PARCELS, registerStatus } from "./fixture";
import { STORAGE } from "./support/accounts";
import { isNarrow, mainNav } from "./support/nav";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Ticket 27: the app shell (D23; the Navigation artboard). The sidebar at
// 1280 px, the icon-only sidebar at 1024 px, the menu drawer at 360 px, the
// page header, and "Find a parcel" for one match and for several. Runs at
// 1280 px and 360 px as the test user, and at 1280 px and 360 px as the test
// admin (the admin-* projects), for the Administration group.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

const ADMIN_PROJECT = /^admin-/;

/** A search text that finds exactly one parcel: a district only that parcel has. */
const ONE = (() => {
  for (const p of PARCELS) {
    const found = findParcels(PARCELS, p.district);
    if (found.length === 1) return { text: p.district, id: p.id };
  }
  throw new Error("no district names a single parcel");
})();

/** A ministry code that finds several parcels (and is not a state's name). */
const SEVERAL = (() => {
  const counts = new Map<string, number>();
  for (const p of PARCELS) counts.set(p.ministry, (counts.get(p.ministry) ?? 0) + 1);
  const [code, count] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
  return { text: code.toLowerCase(), count: findParcels(PARCELS, code).length, max: count };
})();

/** A state with several parcels. */
const STATE = (() => {
  const state = PARCELS.map((p) => p.state).find((s) => PARCELS.filter((p) => p.state === s).length > 1)!;
  return { name: state, count: PARCELS.filter((p) => p.state === state).length };
})();

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`)).toEqual([]);
}

/** Types into the "Find a parcel" box the user can see at this width, and presses Enter. */
async function findParcel(page: Page, text: string) {
  await mainNav(page);
  const box = page.getByRole("searchbox", { name: "Find a parcel" });
  await box.fill(text);
  await box.press("Enter");
}

test.describe("as a user", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(ADMIN_PROJECT.test(testInfo.project.name), "the admin projects run the Administration tests below");
  });

  test("the main navigation has the three groups, marks the current page, and links to every page", async ({ page }) => {
    await page.goto("/");
    let nav = await mainNav(page);
    for (const group of ["Portfolio", "Follow-up", "Reference"]) {
      await expect(nav.getByRole("list", { name: group })).toBeVisible();
    }
    await expect(nav.getByRole("list", { name: "Administration" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    // The register's link shows the number of parcels.
    await expect(nav.getByRole("link", { name: new RegExp(`^Land register\\s*${PARCEL_COUNT}\\s*parcels$`) })).toBeVisible();

    const pages = [
      { link: "By state", url: /\/states$/, h1: "Idle and underutilised land by state" },
      { link: "Land register", url: /\/land$/, h1: "Land register" },
      { link: "Action tracker", url: /\/actions$/, h1: "Action tracker" },
      { link: "Method and limits", url: /\/method$/, h1: "Method and limitations" },
      { link: "Overview", url: /\/$/, h1: "Overview" },
    ];
    for (const target of pages) {
      await nav.getByRole("link", { name: target.link }).click();
      await expect(page).toHaveURL(target.url);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(target.h1);
      nav = await mainNav(page);
      await expect(nav.getByRole("link", { name: target.link })).toHaveAttribute("aria-current", "page");
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    }
  });

  test("a parcel's assessment and scenarios mark Land register as the current page", async ({ page }) => {
    const id = PARCELS[0]!.id;
    for (const path of [`/assessment/${id}`, `/scenarios/${id}`]) {
      await page.goto(path);
      const nav = await mainNav(page);
      await expect(nav.getByRole("link", { name: /^Land register/ })).toHaveAttribute("aria-current", "page");
      if (isNarrow(page)) await page.keyboard.press("Escape");
    }
  });

  test("the Administration group is never in a user's HTML", async ({ page }) => {
    for (const path of ["/", "/land", "/method"]) {
      const response = await page.goto(path);
      const html = (await response?.text()) ?? "";
      expect(html).toContain("Method and limits");
      // ("pending" alone is not checked: the parcel data uses it, as in "Site validation pending".)
      expect(html).not.toMatch(/Administration|Admins only|Land by ministry|\/admin\/|waiting for activation|\d+ pending/);
    }
  });

  test("every page has the same header: breadcrumb, one h1 and a one-line purpose", async ({ page }) => {
    const id = PARCELS[0]!.id;
    const pages = [
      { path: "/", crumbs: ["Portfolio", "Overview"] },
      { path: "/states", crumbs: ["Portfolio", "By state"] },
      { path: "/land", crumbs: ["Portfolio", "Land register"] },
      { path: `/assessment/${id}`, crumbs: ["Portfolio", "Land register", id] },
      { path: `/scenarios/${id}`, crumbs: ["Portfolio", "Land register", id, "Scenario comparison"] },
      { path: "/actions", crumbs: ["Follow-up", "Action tracker"] },
      { path: "/method", crumbs: ["Reference", "Method and limits"] },
    ];
    for (const target of pages) {
      await page.goto(target.path);
      const crumbs = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("listitem");
      await expect(crumbs).toHaveCount(target.crumbs.length);
      for (const [i, crumb] of target.crumbs.entries()) await expect(crumbs.nth(i)).toContainText(crumb);
      await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]')).toHaveText(target.crumbs.at(-1)!);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("h1 + p")).toHaveCount(1);
      expect(await page.locator("body").innerText()).not.toMatch(BANNED);
    }
  });

  test("Find a parcel goes to the parcel's assessment when one parcel matches", async ({ page }) => {
    expect(findParcelHref(PARCELS, ONE.text)).toBe(`/assessment/${ONE.id}`);
    await page.goto("/method");
    await findParcel(page, ONE.text);
    await expect(page).toHaveURL(new RegExp(`/assessment/${ONE.id}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Decision matrix · ${ONE.id}`);
  });

  test("Find a parcel goes to the land register filtered by the text when several match", async ({ page }) => {
    expect(SEVERAL.count).toBeGreaterThan(1);
    await page.goto("/");
    await findParcel(page, SEVERAL.text);
    await expect(page).toHaveURL(new RegExp(`/land\\?q=${SEVERAL.text}$`));
    await expect(page.getByRole("status")).toHaveText(registerStatus({ q: SEVERAL.text }));
    expect(registerStatus({ q: SEVERAL.text })).toMatch(new RegExp(`^Showing ${SEVERAL.count} of `));
    await expect(page.getByRole("searchbox", { name: /Search/ })).toHaveValue(SEVERAL.text);
  });

  test("Find a parcel goes to the register filtered to a state when the text is a state's name", async ({ page }) => {
    await page.goto("/");
    await findParcel(page, STATE.name.toUpperCase());
    await expect(page).toHaveURL(`/land?state=${encodeURIComponent(STATE.name).replace(/%20/g, "+")}`);
    await expect(page.getByRole("status")).toHaveText(registerStatus({ state: STATE.name }));
    expect(registerStatus({ state: STATE.name })).toMatch(new RegExp(`^Showing ${STATE.count} of `));
  });

  test("Find a parcel with no match shows the register's empty state", async ({ page }) => {
    await page.goto("/");
    await findParcel(page, "no-such-parcel");
    await expect(page).toHaveURL(/\/land\?q=no-such-parcel$/);
    await expect(page.getByRole("heading", { name: "No parcels match these filters" })).toBeVisible();
  });
});

test.describe("at 1280 px", () => {
  test.beforeEach(({ page }, testInfo) => {
    test.skip(ADMIN_PROJECT.test(testInfo.project.name) || isNarrow(page), "desktop only");
  });

  test("the sidebar shows labels and groups, and the top bar has the search, the user and sign-out", async ({ page }) => {
    await page.goto("/land");
    await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav).toBeVisible();
    expect((await nav.boundingBox())?.width).toBe(248);
    await expect(nav.getByText("Portfolio", { exact: true })).toBeVisible();
    await expect(nav.getByText("Land register", { exact: true })).toBeVisible();
    await expect(nav.getByText(String(PARCEL_COUNT), { exact: true })).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Find a parcel" })).toBeVisible();
    await expect(page.getByTestId("signed-in-user")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("the search is reached with the keyboard and submitted with Enter", async ({ page }) => {
    await page.goto("/method");
    const box = page.getByRole("searchbox", { name: "Find a parcel" });
    await page.getByRole("link", { name: "d.LAND" }).focus();
    await page.keyboard.press("Tab");
    await expect(box).toBeFocused();
    await page.keyboard.type(ONE.text);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/assessment/${ONE.id}$`));
  });
});

test.describe("at 1024 px", () => {
  test.use({ viewport: { width: 1024, height: 800 } });
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-1280", "runs once, in the desktop project");
  });

  test("the sidebar shows icons only, each with its label as its name and a tooltip on focus", async ({ page }) => {
    await page.goto("/land");
    await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav).toBeVisible();
    expect((await nav.boundingBox())?.width).toBe(72);
    // The labels are visually hidden, but still name the links.
    const register = nav.getByRole("link", { name: new RegExp(`^Land register\\s*${PARCEL_COUNT}\\s*parcels$`) });
    await expect(register).toHaveAttribute("aria-current", "page");
    const overview = nav.getByRole("link", { name: "Overview" });
    const tooltip = overview.locator("[data-tooltip]");
    await expect(tooltip).toBeHidden();
    await overview.focus();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText("Overview");
    await page.keyboard.press("Tab");
    await expect(tooltip).toBeHidden();
    await expect(nav.getByRole("link", { name: "By state" }).locator("[data-tooltip]")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/states$/);
    await expectNoAxeViolations(page);
  });

  test("a tooltip can be dismissed with Esc and hovered without disappearing (WCAG 1.4.13)", async ({ page }) => {
    await page.goto("/land");
    const nav = page.getByRole("navigation", { name: "Main" });
    const overview = nav.getByRole("link", { name: "Overview" });
    const tooltip = overview.locator("[data-tooltip]");

    // Esc hides the tooltip of the focused item; focus moving on shows the next one.
    await overview.focus();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
    await expect(overview).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(nav.getByRole("link", { name: "By state" }).locator("[data-tooltip]")).toBeVisible();

    // Hovering the link shows its tooltip, and moving the pointer onto the tooltip keeps it.
    await page.locator("h1").hover();
    await overview.hover();
    await expect(tooltip).toBeVisible();
    const box = (await tooltip.locator("span").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
    await expect(tooltip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
  });
});

test("a skip link, first on the page, moves past the navigation to the main content", async ({ page }) => {
  await page.goto("/land");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
  await expect(page.locator("main#main")).toHaveCount(1);
});

test.describe("at 360 px", () => {
  test.beforeEach(({ page }, testInfo) => {
    test.skip(ADMIN_PROJECT.test(testInfo.project.name) || !isNarrow(page), "phone only");
  });

  test("a Menu button opens the drawer: search first, focus trapped, Esc closes and returns focus", async ({ page }) => {
    await page.goto("/land");
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    const menu = page.getByRole("button", { name: "Menu" });
    await expect(menu).toHaveAttribute("aria-expanded", "false");

    await menu.focus();
    await page.keyboard.press("Enter");
    const close = page.getByRole("button", { name: "Close" });
    await expect(close).toHaveAttribute("aria-expanded", "true");
    // Focus moves into the drawer, to the search, which comes first.
    await expect(page.getByRole("searchbox", { name: "Find a parcel" })).toBeFocused();
    const nav = page.getByRole("navigation", { name: "Main" });
    for (const group of ["Portfolio", "Follow-up", "Reference"]) {
      await expect(nav.getByRole("list", { name: group })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: /^Land register/ })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expectNoAxeViolations(page);

    // Tab never leaves the top bar and drawer, in either direction.
    const inside = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        return Boolean(el && el !== document.body && document.querySelector("header")?.contains(el));
      });
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await inside()).toBe(true);
    }
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await inside()).toBe(true);
    }
    // The page behind is inert while the drawer is open.
    expect(await page.locator("#app-body").evaluate((el) => (el as HTMLElement).inert)).toBe(true);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(await page.locator("#app-body").evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  });

  test("the Close button closes the drawer and returns focus to it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Menu" })).toBeFocused();
  });

  test("following a link in the drawer goes there and closes it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Action tracker" }).click();
    await expect(page).toHaveURL(/\/actions$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Action tracker");
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Menu" })).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("as an administrator", () => {
  test.use({ storageState: STORAGE.admin });
  test.beforeEach(({}, testInfo) => {
    test.skip(!ADMIN_PROJECT.test(testInfo.project.name), "the admin projects sign in as the test admin");
  });

  test("the Administration group is shown, marked admins only, after the other three", async ({ page }) => {
    await page.goto("/");
    const nav = await mainNav(page);
    const groups = nav.getByRole("list");
    await expect(groups).toHaveCount(4);
    await expect(nav.getByRole("list", { name: "Administration" })).toBeVisible();
    await expect(nav.getByText("Admins only")).toBeVisible();
    const admin = nav.getByRole("list", { name: "Administration" });
    await expect(admin.getByRole("link", { name: /^Accounts/ })).toHaveAttribute("href", "/admin/users");
    await expect(admin.getByRole("link", { name: "Parcels", exact: true })).toHaveAttribute("href", "/admin/parcels");
    await expect(admin.getByRole("link", { name: "Land by ministry" })).toHaveAttribute("href", "/admin/ministries");
    await admin.getByRole("link", { name: "Land by ministry" }).click();
    await expect(page).toHaveURL(/\/admin\/ministries$/);
    await expect((await mainNav(page)).getByRole("link", { name: "Land by ministry" })).toHaveAttribute("aria-current", "page");
  });
});
