import { expect, test, type Locator, type Page } from "@playwright/test";
import { applyFilters, EMPTY_FILTERS, sortParcels, type ParcelFilters, type ParcelSort } from "@/lib/filters";
import { OUTCOME_LABELS } from "@/lib/overview";
import { ESTIMATED_COUNT, PARCEL_COUNT, PARCEL_IDS_BY_ID, REGISTER, registerStatus } from "./fixture";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Land register journey (tickets 15 and 30; ARCHITECTURE.md §10.1, §10.2, §11,
// §12.3). Runs against the seeded synthetic data (data/parcels.json), at
// 1280 px and at 360 px (playwright.config.ts). Expected rows, counts and
// orders come from that file through the same pure functions the page uses
// (./fixture.ts), so they follow the data. From 640 px the parcels are a
// sortable table; below it, cards with a "Sort by" menu and the filters behind
// a "Filters" button.

const BANNER = "Synthetic demonstration data — not for official decisions.";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640;
const table = (page: Page) => page.getByRole("table");
const cards = (page: Page) => page.getByRole("list", { name: "Parcel cards" }).getByRole("listitem");
/** The parcel rows on screen: table rows from 640 px, cards below. */
const rows = (page: Page) => (isPhone(page) ? cards(page) : table(page).locator("tbody tr"));
const panel = (page: Page) => page.getByRole("complementary", { name: /^DL-/ });
const status = (page: Page) => page.getByRole("status");
const search = (page: Page) => page.getByRole("searchbox", { name: "Search by ID, district or ministry" });

/** The IDs the page lists, in order. */
async function shownIds(page: Page): Promise<string[]> {
  const links = rows(page).getByRole("link", { name: / — show details$/ });
  return (await links.allInnerTexts()).map((t) => t.replace(/\s*—.*$/s, "").trim());
}

/** The IDs the register should list for these filters and this sort. */
function expectedIds(filters: Partial<ParcelFilters> = {}, sort: ParcelSort = { key: "parcel", dir: "asc" }): string[] {
  return sortParcels(applyFilters(REGISTER, { ...EMPTY_FILTERS, ...filters }), sort).map((p) => p.id);
}

/** Waits until React has hydrated `locator`, so a click or key press is handled. */
async function hydrated(locator: Locator) {
  await expect
    .poll(() => locator.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))))
    .toBe(true);
}

/** On a phone, opens the folded filters. */
async function openFilters(page: Page) {
  if (!isPhone(page)) return;
  const button = page.getByRole("button", { name: /^Filters · / });
  await hydrated(button);
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
}

const chip = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^${label}, \\d+ parcels?$`) });

async function expectCommon(page: Page) {
  await expect(page.getByText(BANNER)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
}

test("lists every parcel in ID order, with the status line, and selects the first one", async ({ page }) => {
  await page.goto("/land");
  await expect(page.getByRole("heading", { level: 1, name: "Land register" })).toBeVisible();
  await expect(status(page)).toHaveText(registerStatus());
  await expect(rows(page)).toHaveCount(PARCEL_COUNT);
  expect(await shownIds(page)).toEqual(PARCEL_IDS_BY_ID);

  // Rows are computed by the engine from the data.
  const wpk = rows(page).filter({ hasText: "DL-WPK-002" });
  await expect(wpk).toContainText("Kepong");
  await expect(wpk).toContainText("W.P. Kuala Lumpur");
  await expect(wpk).toContainText("2.8");
  await expect(wpk).toContainText("Underutilised");
  await expect(wpk).toContainText("Further review");
  await expect(wpk).toContainText("Blocked at Gate 1");

  if (isPhone(page)) {
    // Below 640 px the rows are cards, and the table is not shown.
    await expect(table(page)).toBeHidden();
    await expect(page.getByLabel("Sort by")).toHaveValue("parcel:asc");
  } else {
    // Accessible table: caption, sortable column headers and row headers.
    await expect(table(page).locator("caption")).toHaveText(
      `${PARCEL_COUNT} parcels, ${ESTIMATED_COUNT} of them estimated · sorted by parcel, A to Z · area in hectares · suggested pathway is advisory`,
    );
    const headers = table(page).locator("thead th[scope=col]");
    await expect(headers).toHaveText([/^Parcel/, /^District/, /^Ministry/, /^Area \(ha\)/, /^Utilisation/, /^Suggested pathway/]);
    await expect(headers.first()).toHaveAttribute("aria-sort", "ascending");
    await expect(table(page).locator("thead th[aria-sort]")).toHaveCount(1);
    await expect(table(page).locator("tbody th[scope=row]")).toHaveCount(PARCEL_COUNT);
  }

  // With nothing selected, the first parcel shown is.
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText(PARCEL_IDS_BY_ID[0]!);
  await expect(page.getByRole("link", { name: `${PARCEL_IDS_BY_ID[0]} — show details` })).toHaveAttribute("aria-current", "true");
  await expectCommon(page);
});

test("the detail panel shows the selected parcel's facts, pathway, verification status and evidence", async ({ page }) => {
  const sel = REGISTER.find((p) => p.id === "DL-SEL-001")!;
  await page.goto("/land?parcel=DL-SEL-001");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("DL-SEL-001");
  await expect(panel(page)).toContainText("Petaling, Selangor · KPM");
  await expect(panel(page)).toContainText("4.2 ha");
  await expect(panel(page)).toContainText(
    sel.outcome === "further_review" ? "Further review needed" : `Suggested for review: ${OUTCOME_LABELS[sel.outcome]}`,
  );
  await expect(panel(page)).toContainText("Verification status: evidence recorded for all Gate 1 checks");
  await expect(panel(page)).toContainText("4 options assessed · 3 eligible · 1 restricted (consider disposal)");
  await expect(panel(page)).toContainText("synthetic, not a JPPH valuation");
  const evidence = panel(page).getByRole("list", { name: "Evidence (6)" });
  await expect(evidence.getByRole("listitem")).toHaveCount(6);
  await expect(evidence).toContainText("E1 · Title search extract for DL-SEL-001");
  await expect(evidence).toContainText("JKPTG land record (simulated) · as of 12 Sep 2026");
  await expect(panel(page).getByRole("link", { name: "Assess options" })).toHaveAttribute("href", "/assessment/DL-SEL-001");
  await expect(panel(page).getByRole("link", { name: "Compare scenarios" })).toHaveAttribute("href", "/scenarios/DL-SEL-001");
  await expectCommon(page);

  await panel(page).getByRole("link", { name: "Assess options" }).click();
  await expect(page).toHaveURL(/\/assessment\/DL-SEL-001$/);
});

test("selecting a parcel opens its evidence, moves focus there, and survives a reload", async ({ page }) => {
  await page.goto("/land");
  const link = page.getByRole("link", { name: "DL-PNG-006 — show details" });
  await hydrated(link);
  await link.click();
  await expect(page).toHaveURL(/\/land\?parcel=DL-PNG-006$/);

  const heading = panel(page).getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("DL-PNG-006");
  await expect(heading).toBeFocused();
  await expect(panel(page)).toContainText("Title status");
  await expect(panel(page)).toContainText("Not recorded");
  await expect(panel(page)).toContainText("Verification status: Gate 1 checks need verification for 2 options");

  await page.reload();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("DL-PNG-006");
  await expect(page.getByRole("link", { name: "DL-PNG-006 — show details" })).toHaveAttribute("aria-current", "true");
});

test("search, drop-downs and the new pathway filter combine, keep the selection, and survive a reload", async ({ page }) => {
  await page.goto("/land?parcel=DL-KDH-003");
  await openFilters(page);
  const ministry = page.getByLabel("Ministry", { exact: true });
  await hydrated(ministry);
  await ministry.selectOption("KPM");
  await expect(page).toHaveURL(/\/land\?ministry=KPM&parcel=DL-KDH-003$/);
  await expect(status(page)).toHaveText(registerStatus({ ministry: "KPM" }));
  expect(await shownIds(page)).toEqual(expectedIds({ ministry: "KPM" }));
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("DL-KDH-003");

  // Suggested pathway (ticket 30): every option is listed, whether or not any parcel has it.
  const pathway = page.getByLabel("Suggested pathway");
  await expect(pathway.locator("option")).toHaveText([
    "Any",
    "Retain",
    "Repurpose",
    "Lease / shared use",
    "Consider disposal",
    "Further review",
  ]);
  await pathway.selectOption("further_review");
  await expect(page).toHaveURL(/\/land\?ministry=KPM&pathway=further_review&parcel=DL-KDH-003$/);
  const both = { ministry: "KPM", pathway: "further_review" } as const;
  expect(expectedIds(both).length).toBeGreaterThan(0);
  expect(await shownIds(page)).toEqual(expectedIds(both));
  await expect(status(page)).toHaveText(registerStatus(both));

  await search(page).fill("Kota");
  await expect(page).toHaveURL(/\/land\?ministry=KPM&pathway=further_review&q=Kota&parcel=DL-KDH-003$/);
  const all = { ...both, q: "Kota" };
  await expect(status(page)).toHaveText(registerStatus(all));
  expect(await shownIds(page)).toEqual(expectedIds(all));
  // The parcel in the URL is filtered out, so the first parcel shown is selected.
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText(expectedIds(all)[0]!);

  await page.reload();
  await openFilters(page);
  await expect(page.getByLabel("Ministry", { exact: true })).toHaveValue("KPM");
  await expect(page.getByLabel("Suggested pathway")).toHaveValue("further_review");
  await expect(search(page)).toHaveValue("Kota");
  expect(await shownIds(page)).toEqual(expectedIds(all));
});

test("utilisation chips show their counts, choose several, and live in the URL", async ({ page }) => {
  await page.goto("/land?state=Johor");
  await openFilters(page);
  const inJohor = REGISTER.filter((p) => p.state === "Johor");
  const count = (u: string) => inJohor.filter((p) => p.utilisation === u).length;
  const idle = chip(page, "Idle");
  const under = chip(page, "Underutilised");
  // Each chip counts the parcels matching the other filters.
  await expect(idle).toContainText(`(${count("idle")})`);
  await expect(under).toContainText(`(${count("underutilised")})`);
  await expect(chip(page, "Utilised")).toContainText(`(${count("utilised")})`);
  await expect(chip(page, "Unknown")).toContainText(`(${count("unknown")})`);
  await expect(idle).toHaveAttribute("aria-pressed", "false");

  await hydrated(idle);
  await idle.click();
  await expect(page).toHaveURL(/\/land\?state=Johor&utilisation=idle$/);
  await expect(idle).toHaveAttribute("aria-pressed", "true");
  await under.click();
  await expect(page).toHaveURL(/\/land\?state=Johor&utilisation=idle%2Cunderutilised$/);
  await expect(under).toHaveAttribute("aria-pressed", "true");
  const two = { state: "Johor", utilisation: ["idle", "underutilised"] as const };
  expect(await shownIds(page)).toEqual(expectedIds(two));
  await expect(status(page)).toHaveText(registerStatus(two));
  // Choosing a chip does not change the counts.
  await expect(idle).toContainText(`(${count("idle")})`);

  await page.reload();
  await openFilters(page);
  await expect(chip(page, "Idle")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "Underutilised")).toHaveAttribute("aria-pressed", "true");
  expect(await shownIds(page)).toEqual(expectedIds(two));

  // Pressing a chosen chip again removes it.
  await hydrated(chip(page, "Idle"));
  await chip(page, "Idle").click();
  await expect(page).toHaveURL(/\/land\?state=Johor&utilisation=underutilised$/);
  expect(await shownIds(page)).toEqual(expectedIds({ state: "Johor", utilisation: ["underutilised"] }));
});

test("sorting is held in the URL, combines with the filters, and survives a reload", async ({ page }) => {
  await page.goto("/land?ministry=KPM");
  const byArea: ParcelSort = { key: "area", dir: "desc" };
  if (isPhone(page)) {
    const sortBy = page.getByLabel("Sort by");
    await hydrated(sortBy);
    await sortBy.selectOption("area:desc");
  } else {
    const areaLink = table(page).getByRole("columnheader", { name: /^Area \(ha\)/ }).getByRole("link");
    // Area starts largest first, and the link says so.
    await expect(areaLink).toHaveAccessibleName(/, sort descending$/);
    await areaLink.click();
  }
  await expect(page).toHaveURL(/\/land\?ministry=KPM&sort=area&dir=desc$/);
  expect(await shownIds(page)).toEqual(expectedIds({ ministry: "KPM" }, byArea));
  // The largest parcel shown comes first, so it is selected.
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText(expectedIds({ ministry: "KPM" }, byArea)[0]!);
  if (!isPhone(page)) {
    const area = table(page).getByRole("columnheader", { name: /^Area \(ha\)/ });
    await expect(area).toHaveAttribute("aria-sort", "descending");
    await expect(area.getByRole("link")).toHaveAccessibleName(/, sort ascending$/);
    await expect(table(page).getByRole("columnheader", { name: /^Parcel/ })).not.toHaveAttribute("aria-sort", /.*/);
    await expect(table(page).locator("caption")).toContainText("sorted by area (ha), largest first");
    // The same header again turns the sort round.
    await area.getByRole("link").click();
    await expect(page).toHaveURL(/\/land\?ministry=KPM&sort=area&dir=asc$/);
    await expect(area).toHaveAttribute("aria-sort", "ascending");
    expect(await shownIds(page)).toEqual(expectedIds({ ministry: "KPM" }, { key: "area", dir: "asc" }));
    await page.goto("/land?ministry=KPM&sort=area&dir=desc");
  }

  await page.reload();
  expect(await shownIds(page)).toEqual(expectedIds({ ministry: "KPM" }, byArea));

  // A filter change keeps the sort; so does "Clear all filters".
  await search(page).fill("DL-S");
  await expect(page).toHaveURL(/\/land\?ministry=KPM&q=DL-S&sort=area&dir=desc$/);
  expect(await shownIds(page)).toEqual(expectedIds({ ministry: "KPM", q: "DL-S" }, byArea));
  await page.getByRole("link", { name: "Clear all filters" }).click();
  await expect(page).toHaveURL(/\/land\?sort=area&dir=desc$/);
  expect(await shownIds(page)).toEqual(expectedIds({}, byArea));
});

test("the empty state appears, and clearing filters restores the list", async ({ page }) => {
  await page.goto("/land?state=Johor&ministry=KKM&utilisation=idle&q=Kuching");
  await expect(status(page)).toHaveText(`Showing 0 of ${PARCEL_COUNT} parcels · 0.0 ha`);
  await expect(page.getByRole("table")).toHaveCount(0);

  const empty = page.getByRole("region", { name: "No parcels match these filters" });
  await expect(empty).toBeVisible();
  await expect(empty).toContainText(`None of the ${PARCEL_COUNT} parcels match all four filters.`);
  await expectCommon(page);

  await empty.getByRole("link", { name: "Clear all filters" }).click();
  await expect(page).toHaveURL(/\/land$/);
  await expect(rows(page)).toHaveCount(PARCEL_COUNT);
  await expect(search(page)).toHaveValue("");
});

test("the filters and the sort can be operated with the keyboard", async ({ page }) => {
  await page.goto("/land");
  if (isPhone(page)) {
    const button = page.getByRole("button", { name: /^Filters · none applied/ });
    await hydrated(button);
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
  }
  // Tab from the search box reaches the next control.
  await hydrated(search(page));
  await search(page).focus();
  await page.keyboard.press("Tab");
  await expect(
    isPhone(page) ? page.getByRole("button", { name: /^Filters · / }) : page.getByLabel("State or territory"),
  ).toBeFocused();

  // A chip toggles with Space.
  const unknown = chip(page, "Unknown");
  await unknown.focus();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\/land\?utilisation=unknown$/);
  await expect(unknown).toHaveAttribute("aria-pressed", "true");

  if (isPhone(page)) {
    const sortBy = page.getByLabel("Sort by");
    await sortBy.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page).toHaveURL(/\/land\?utilisation=unknown&sort=parcel&dir=desc$/);
  } else {
    // A column header sorts with Enter.
    await table(page).getByRole("columnheader", { name: /^District/ }).getByRole("link").focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/land\?utilisation=unknown&sort=district&dir=asc$/);
    await expect(table(page).getByRole("columnheader", { name: /^District/ })).toHaveAttribute("aria-sort", "ascending");
  }
});

test("the page fits the screen: a table that scrolls inside its region, or cards", async ({ page }) => {
  await page.goto("/land");
  if (isPhone(page)) {
    await expect(cards(page).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Parcel table, scrolls sideways on small screens" })).toBeHidden();
    // The folded filters are hidden until the button opens them.
    await expect(page.getByLabel("Ministry", { exact: true })).toBeHidden();
    await openFilters(page);
    await expect(page.getByLabel("Ministry", { exact: true })).toBeVisible();
  } else {
    const region = page.getByRole("region", { name: "Parcel table, scrolls sideways on small screens" });
    await expect(region).toBeVisible();
    await expect(region).toHaveAttribute("tabindex", "0");
    await expect(page.getByRole("button", { name: /^Filters · / })).toBeHidden();
  }
  // The page itself never scrolls sideways.
  const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(pageOverflow).toBeLessThanOrEqual(0);
});
