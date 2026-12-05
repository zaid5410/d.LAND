import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { findDestination } from "@/lib/find";
import { countMatching, PARCEL_COUNT, PARCELS } from "./fixture";
import { STORAGE } from "./support/accounts";
import { openMenuIfNarrow } from "./support/nav";

// The app shell (ticket 27, D23; ARCHITECTURE.md §10.2, §11): the sidebar at
// 1280 px, the icon-only sidebar at 1024 px, the menu drawer at 360 px, the
// "Find a parcel" search for one match and for several, and the page header.
// Runs at 1280 px and 360 px (playwright.config.ts); the 1024 px test sets its
// own width.

const BANNER = "Synthetic demonstration data — not for official decisions.";
const BANNED = /\b(approved|recommended action|savings|live)\b/i;
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

const USER_GROUPS = [
  ["Portfolio", ["Overview", "By state", "Land register"]],
  ["Follow-up", ["Action tracker"]],
  ["Reference", ["Method and limits"]],
] as const;

/** Each page in the navigation, its breadcrumb and its h1. */
const PAGES = [
  { path: "/", crumb: "Portfolio›Overview", h1: "Federal land portfolio overview", item: "Overview" },
  { path: "/states", crumb: "Portfolio›By state", h1: "Idle and underutilised land by state", item: "By state" },
  { path: "/land", crumb: "Portfolio›Land register", h1: "Land register", item: "Land register" },
  { path: "/actions", crumb: "Follow-up›Action tracker", h1: "Action tracker", item: "Action tracker" },
  { path: "/method", crumb: "Reference›Method and limits", h1: "Method and limitations", item: "Method and limits" },
];

/** One match (a district only one parcel has) and several (a state with more than one). */
const ONE = PARCELS.map((p) => p.district).find((d) => findDestination(PARCELS, d).startsWith("/assessment/"))!;
const ONE_ID = PARCELS.find((p) => p.district === ONE)!.id;
const SEVERAL = "Selangor";
const SEVERAL_COUNT = countMatching({ q: SEVERAL });

const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 1280) < 960;
const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main" });
const menuButton = (page: Page) => page.getByRole("button", { name: /^(Menu|Close)$/ });

/** The group titles and item labels, as the navigation lists them. */
async function groupsOf(nav: Locator): Promise<[string, string[]][]> {
  const lists = nav.getByRole("list");
  const out: [string, string[]][] = [];
  for (let i = 0; i < (await lists.count()); i++) {
    const list = lists.nth(i);
    const title = await list.evaluate((el) => document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent ?? "");
    const labels = await list.getByRole("link").evaluateAll((links) =>
      links.map((a) => a.querySelector("span")?.textContent?.trim() ?? ""),
    );
    out.push([title, labels]);
  }
  return out;
}

test.beforeAll(() => {
  // The fixture must give the search a real "one match" and "several" case.
  expect(ONE).toBeTruthy();
  expect(SEVERAL_COUNT).toBeGreaterThan(1);
});

test.describe("at 1280 px", () => {
  test.beforeEach(({ page }) => test.skip(isNarrow(page), "the sidebar is shown from 960 px"));

  test("the sidebar shows three groups and marks the current page", async ({ page }) => {
    await page.goto("/land");
    await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
    const nav = mainNav(page);
    await expect(nav).toBeVisible();
    expect(await groupsOf(nav)).toEqual(USER_GROUPS.map(([t, items]) => [t, [...items]]));
    await expect(nav.getByRole("link", { name: /^Land register/ })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: /^Land register/ })).toHaveAccessibleName(`Land register ${PARCEL_COUNT} parcels`);
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(menuButton(page)).toBeHidden();

    // Moving through the sidebar moves the mark.
    await nav.getByRole("link", { name: "Action tracker" }).click();
    await expect(page).toHaveURL("/actions");
    await expect(nav.getByRole("link", { name: "Action tracker" })).toHaveAttribute("aria-current", "page");
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);

    // A parcel's pages belong to the land register.
    await page.goto("/assessment/DL-SEL-001");
    await expect(nav.getByRole("link", { name: /^Land register/ })).toHaveAttribute("aria-current", "page");
  });

  test("the top bar has the search, the user's name and Sign out", async ({ page }) => {
    await page.goto("/");
    const header = page.getByRole("banner");
    await expect(header.getByRole("searchbox", { name: "Find a parcel" })).toBeVisible();
    await expect(header.getByTestId("signed-in-user")).toBeVisible();
    await expect(header.getByRole("link", { name: /Change password/ })).toBeVisible();
    await expect(header.getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test("Find a parcel goes to the parcel when one matches", async ({ page }) => {
    await page.goto("/");
    const search = page.getByRole("searchbox", { name: "Find a parcel" });
    await search.fill(ONE);
    await search.press("Enter");
    await expect(page).toHaveURL(`/assessment/${ONE_ID}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Decision matrix · ${ONE_ID}`);

    // A full parcel ID, typed in lower case, goes straight to it too.
    await search.fill("dl-wpk-002");
    await search.press("Enter");
    await expect(page).toHaveURL("/assessment/DL-WPK-002");
  });

  test("Find a parcel goes to the land register filtered by the text when several match", async ({ page }) => {
    await page.goto("/method");
    const search = page.getByRole("searchbox", { name: "Find a parcel" });
    await search.fill(SEVERAL);
    await search.press("Enter");
    await expect(page).toHaveURL(`/land?q=${SEVERAL}`);
    await expect(page.getByRole("status")).toHaveText(`Showing ${SEVERAL_COUNT} of ${PARCEL_COUNT} parcels matching “${SEVERAL}”`);

    // Nothing matching shows the register's empty state.
    await search.fill("zzzz");
    await search.press("Enter");
    await expect(page).toHaveURL("/land?q=zzzz");
    await expect(page.getByRole("status")).toHaveText(`Showing 0 of ${PARCEL_COUNT} parcels matching “zzzz”`);
  });

  test("the sidebar and search work with the keyboard alone", async ({ page }) => {
    await page.goto("/");
    // The skip link comes first, then the banner's and top bar's stops, then the sidebar.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
    const search = page.getByRole("searchbox", { name: "Find a parcel" });
    await search.focus();
    await page.keyboard.type(SEVERAL);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/land?q=${SEVERAL}`);
    await mainNav(page).getByRole("link", { name: "By state" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/states");
  });
});

test("at 1024 px the sidebar shows icons, with each label as a tooltip and the link's name", async ({ page }) => {
  test.skip(isNarrow(page), "runs once, from the 1280 px project");
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/");
  const nav = mainNav(page);
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  expect(box?.width).toBeLessThanOrEqual(72);

  const link = nav.getByRole("link", { name: "By state" });
  await expect(link).toHaveAccessibleName("By state");
  const tip = link.locator("span").first();
  await expect(tip).toHaveCSS("opacity", "0");

  // Keyboard focus shows the label; Esc hides it again (WCAG 1.4.13).
  await link.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await expect(tip).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCSS("opacity", "0");

  // Hovering shows it too.
  await nav.getByRole("link", { name: "Overview" }).hover();
  await expect(nav.getByRole("link", { name: "Overview" }).locator("span").first()).toHaveCSS("opacity", "1");

  // The top bar keeps its search and Sign out; there is no Menu button.
  await expect(page.getByRole("searchbox", { name: "Find a parcel" })).toBeVisible();
  await expect(menuButton(page)).toBeHidden();
  await expect(page.locator("h1")).toHaveCount(1);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test.describe("at 360 px", () => {
  test.beforeEach(({ page }) => test.skip(!isNarrow(page), "the menu drawer is shown below 960 px"));

  test("the Menu button opens a drawer: search first, then the groups, then the user", async ({ page }) => {
    await page.goto("/land");
    await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
    await expect(mainNav(page)).toBeHidden();
    await expect(page.getByRole("searchbox", { name: "Find a parcel" })).toBeHidden();
    const button = menuButton(page);
    await expect(button).toHaveText("Menu");
    await expect(button).toHaveAttribute("aria-expanded", "false");

    await openMenuIfNarrow(page);
    await expect(button).toHaveText("Close");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const drawer = page.locator(`#${await button.getAttribute("aria-controls")}`);
    await expect(drawer).toBeVisible();
    // Focus moves into the drawer, to the search, which comes first.
    await expect(drawer.getByRole("searchbox", { name: "Find a parcel" })).toBeFocused();
    expect(await groupsOf(mainNav(page))).toEqual(USER_GROUPS.map(([t, items]) => [t, [...items]]));
    await expect(mainNav(page).getByRole("link", { name: /^Land register/ })).toHaveAttribute("aria-current", "page");
    await expect(drawer.getByRole("link", { name: /Change password/ })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Sign out" })).toBeVisible();
    // The page behind is inert while the drawer is open.
    await expect(page.locator("#page-content")).toHaveAttribute("inert", "");

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  });

  test("focus stays in the drawer, Esc closes it, and focus returns to the button", async ({ page }) => {
    await page.goto("/");
    const button = menuButton(page);
    await openMenuIfNarrow(page);
    const drawer = page.locator("#site-drawer");
    const stops = await drawer.locator("a[href]:visible, button:visible, input:visible").count();
    expect(stops).toBe(8); // search, five pages, Change password, Sign out

    // Tab from the search through every stop in the drawer, then round to the Menu button and back in.
    for (let i = 0; i < stops - 1; i++) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => document.getElementById("site-drawer")!.contains(document.activeElement));
      expect(inside, `Tab ${i + 1} stays in the drawer`).toBe(true);
    }
    await expect(drawer.getByRole("button", { name: "Sign out" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(button).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(drawer.getByRole("searchbox", { name: "Find a parcel" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(button).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(drawer.getByRole("button", { name: "Sign out" })).toBeFocused();

    // Every stop draws a visible focus ring.
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
    expect(outline).not.toBe("none");

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#page-content")).not.toHaveAttribute("inert", "");

    // Enter on the button opens it again; the button closes it too.
    await page.keyboard.press("Enter");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("searchbox", { name: "Find a parcel" })).toBeFocused();
    await button.click();
    await expect(drawer).toBeHidden();
    await expect(button).toBeFocused();
  });

  test("choosing a page in the drawer goes there and closes it", async ({ page }) => {
    await page.goto("/");
    await openMenuIfNarrow(page);
    await mainNav(page).getByRole("link", { name: "By state" }).click();
    await expect(page).toHaveURL("/states");
    await expect(page.locator("#site-drawer")).toBeHidden();
    await expect(menuButton(page)).toBeFocused();
    await openMenuIfNarrow(page);
    await expect(mainNav(page).getByRole("link", { name: "By state" })).toHaveAttribute("aria-current", "page");
  });

  test("Find a parcel in the drawer, for one match and for several", async ({ page }) => {
    await page.goto("/");
    await openMenuIfNarrow(page);
    await page.keyboard.type(ONE);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/assessment/${ONE_ID}`);
    await expect(page.locator("#site-drawer")).toBeHidden();

    // The field is empty again for the next search.
    await openMenuIfNarrow(page);
    await expect(page.getByRole("searchbox", { name: "Find a parcel" })).toHaveValue("");
    await page.keyboard.type(SEVERAL);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/land?q=${SEVERAL}`);
    await expect(page.getByRole("status")).toHaveText(`Showing ${SEVERAL_COUNT} of ${PARCEL_COUNT} parcels matching “${SEVERAL}”`);
    await expect(page.locator("#site-drawer")).toBeHidden();
  });
});

test("every page has the same header: breadcrumb, one h1 and its purpose", async ({ page }) => {
  for (const p of PAGES) {
    await page.goto(p.path);
    await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveText(p.crumb);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]')).toHaveText(p.item);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(p.h1);
    expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  }
  await page.goto("/assessment/DL-SEL-001");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveText("Land register›DL-SEL-001›Decision matrix");
});

test("a user who is not an administrator never receives the Administration group", async ({ page }) => {
  for (const path of ["/", "/land", "/method", "/admin/users"]) {
    // The HTML as sent, including the data for the client.
    const html = await (await page.request.get(path)).text();
    expect(html, path).toContain("Land register");
    expect(html, path).not.toMatch(/Administration|Admins only|Land by ministry|\/admin\/(users|ministries)/);
  }
  await page.goto("/");
  await openMenuIfNarrow(page);
  await expect(mainNav(page).getByText("Administration")).toHaveCount(0);
});

test.describe("signed in as an administrator", () => {
  test.use({ storageState: STORAGE.admin });

  test("the Administration group is added, marked for admins only", async ({ page }) => {
    await page.goto("/admin/ministries");
    await openMenuIfNarrow(page);
    const nav = mainNav(page);
    expect(await groupsOf(nav)).toEqual([
      ...USER_GROUPS.map(([t, items]) => [t, [...items]]),
      ["Administration", ["Accounts", "Land by ministry"]],
    ]);
    await expect(nav.getByText("Admins only")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Land by ministry" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveText("Administration›Land by ministry");
  });
});
