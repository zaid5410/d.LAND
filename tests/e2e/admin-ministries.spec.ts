import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { ministryInfo } from "@/lib/config/ministries";
import { applyFilters, EMPTY_FILTERS } from "@/lib/filters";
import { formatHectares, formatHectaresNumber, formatPercent } from "@/lib/format";
import { SUMMARY_UTILISATIONS, summariseByMinistry, type MinistryFigures, type MinistrySummary } from "@/lib/ministries";
import { countMatching, FILTER_STATES, PARCEL_COUNT, PARCELS, registerStatus } from "./fixture";
import { STORAGE } from "./support/accounts";
import { mainNav } from "./support/nav";

// Land summary by ministry (ticket 24; ARCHITECTURE.md §10.2, D20). Runs at
// 1280 px and 360 px, signed in as the test admin (playwright.config.ts).
// Expected figures come from data/parcels.json through the same pure function
// the page uses; tests/ministry-summary.test.ts pins the function itself.

const BANNER = "Synthetic demonstration data — not for official decisions.";
const BANNED = /\b(approved|recommended action|savings|live)\b/i;
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

function expected(state: string | null = null): MinistrySummary & { shown: number } {
  const shown = applyFilters(PARCELS, { ...EMPTY_FILTERS, state });
  return { ...summariseByMinistry(shown), shown: shown.length };
}

const ALL = expected();

const share = (value: number | null) => (value === null ? "—" : formatPercent(value, 1));

/** What a table row should read after its header cell. */
function expectedFigures(f: MinistryFigures): string[] {
  return [
    String(f.parcels),
    formatHectaresNumber(f.ha),
    share(f.parcelShare),
    share(f.areaShare),
    ...SUMMARY_UTILISATIONS.flatMap((u) => [String(f.byUtilisation[u].parcels), formatHectaresNumber(f.byUtilisation[u].ha)]),
  ];
}

function table(page: Page): Locator {
  return page.getByRole("table");
}

/** A ministry's link to the land register. Its name ends with text for screen readers. */
function registerLink(page: Page, code: string): Locator {
  return page.getByRole("link", { name: new RegExp(`\\(${code}\\)\\s*, open in the land register$`) });
}

async function figureCells(row: Locator): Promise<string[]> {
  return (await row.locator("td").allInnerTexts()).map((t) => t.trim());
}

async function expectSummary(page: Page, want: MinistrySummary & { shown: number }) {
  await expect(page.getByRole("status")).toHaveText(`Summarising ${want.shown} of ${PARCEL_COUNT} parcels`);
  await expect(page.getByTestId("tile-ministries")).toContainText(String(want.rows.length));
  await expect(page.getByTestId("tile-parcels")).toContainText(String(want.total.parcels));
  await expect(page.getByTestId("tile-hectares")).toContainText(formatHectares(want.total.ha));

  if (want.rows.length === 0) {
    await expect(table(page)).toHaveCount(0);
    return;
  }
  // One row per ministry, largest total area first, then the total row.
  const bodyRows = table(page).locator("tbody tr");
  await expect(bodyRows).toHaveCount(want.rows.length);
  for (const [i, row] of want.rows.entries()) {
    const header = bodyRows.nth(i).getByRole("rowheader");
    await expect(header).toContainText(`${row.nameEn} (${row.code})`);
    await expect(header).toContainText(row.nameMs);
    expect(await figureCells(bodyRows.nth(i)), row.code).toEqual(expectedFigures(row));
  }
  const totalRow = table(page).locator("tfoot tr");
  await expect(totalRow.getByRole("rowheader")).toHaveText("All ministries");
  expect(await figureCells(totalRow)).toEqual(expectedFigures(want.total));
}

test("an administrator sees every ministry's parcels and area, largest first, with a total row", async ({ page }) => {
  await page.goto("/admin/ministries");
  await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Land by ministry");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]')).toHaveText("Land by ministry");
  await expect((await mainNav(page)).getByRole("link", { name: "Land by ministry" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");

  expect(ALL.rows.length).toBeGreaterThanOrEqual(10);
  expect(ALL.total.parcels).toBe(PARCEL_COUNT);
  await expectSummary(page, ALL);

  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test("the Administration group links to both admin pages", async ({ page }) => {
  await page.goto("/");
  await (await mainNav(page)).getByRole("link", { name: /^Accounts/ }).click();
  await expect(page).toHaveURL("/admin/users");
  await (await mainNav(page)).getByRole("link", { name: "Land by ministry" }).click();
  await expect(page).toHaveURL("/admin/ministries");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Land by ministry");
  await (await mainNav(page)).getByRole("link", { name: /^Accounts/ }).click();
  await expect(page).toHaveURL("/admin/users");
});

test("the state filter narrows every figure, keeps the links in step, and survives a reload", async ({ page }) => {
  const state = "Selangor";
  const want = expected(state);
  expect(want.shown).toBeGreaterThan(0);
  expect(want.shown).toBeLessThan(PARCEL_COUNT);

  await page.goto("/admin/ministries");
  // Only the state filter is offered here, listing the states in the data.
  await expect(page.getByRole("combobox")).toHaveCount(1);
  const select = page.getByRole("combobox", { name: "State", exact: true });
  expect((await select.locator("option").allInnerTexts()).slice(1)).toEqual(FILTER_STATES);
  await select.selectOption(state);
  await expect(page).toHaveURL(/\/admin\/ministries\?state=Selangor$/);
  await expectSummary(page, want);

  await page.reload();
  await expect(select).toHaveValue(state);
  await expectSummary(page, want);

  // A ministry link keeps the state, so the register lists exactly the parcels counted.
  const row = want.rows[0]!;
  await registerLink(page, row.code).click();
  await expect(page).toHaveURL(`/land?${new URLSearchParams({ state, ministry: row.code })}`);
  expect(countMatching({ state, ministry: row.code })).toBe(row.parcels);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ state, ministry: row.code }));

  await page.goto(`/admin/ministries?state=${state}`);
  await page.getByRole("link", { name: "Clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/ministries$/);
  await expectSummary(page, ALL);
});

test("each ministry links to the land register filtered to that ministry", async ({ page }) => {
  const row = ALL.rows[0]!;
  await page.goto("/admin/ministries");
  const link = registerLink(page, row.code);
  await expect(link).toContainText(`${ministryInfo(row.code)!.nameEn} (${row.code})`);
  await link.click();
  await expect(page).toHaveURL(`/land?ministry=${row.code}`);
  expect(countMatching({ ministry: row.code })).toBe(row.parcels);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ ministry: row.code }));
});

test("a state with no parcels shows the empty state and zero totals", async ({ page }) => {
  await page.goto("/admin/ministries?state=Nowhere");
  await expect(page.getByTestId("empty-state")).toContainText("No parcels match these filters");
  await expectSummary(page, expected("Nowhere"));
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  await page.getByRole("link", { name: "clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/ministries$/);
  await expectSummary(page, ALL);
});

test("other filter parameters in the URL are ignored", async ({ page }) => {
  await page.goto("/admin/ministries?ministry=KPM&utilisation=idle&q=zzzz");
  await expectSummary(page, ALL);
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("gets the not-found page at /admin/ministries", async ({ page }) => {
    await page.goto("/admin/ministries");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
    await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect((await mainNav(page)).getByRole("link", { name: "Land by ministry" })).toHaveCount(0);
  });
});

test("signed out, the page sends you to sign in and back", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/admin/ministries?state=Johor");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fministries%3Fstate%3DJohor$/);
  await context.close();
});
