import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { applyFilters, EMPTY_FILTERS } from "@/lib/filters";
import { formatHectares, formatPercent } from "@/lib/format";
import {
  DEFAULT_MINISTRY_VIEW,
  ministryRowsShown,
  shareInUnit,
  summariseByMinistry,
  UTILISATION_LETTERS,
  utilisationSplit,
  type MinistryFigures,
  type MinistrySummary,
  type MinistryUnit,
  type MinistryView,
} from "@/lib/ministries";
import { countMatching, FILTER_STATES, PARCEL_COUNT, PARCELS, registerStatus } from "./fixture";
import { STORAGE } from "./support/accounts";
import { hydrated } from "./support/hydration";
import { mainNav } from "./support/nav";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Land summary by ministry (tickets 24 and 31; artboard 6; ARCHITECTURE.md
// §10.2, D20). Runs at 1280 px and 360 px, signed in as the test admin
// (playwright.config.ts). Expected figures come from data/parcels.json
// through the same pure functions the page uses;
// tests/ministry-summary.test.ts and tests/ministries-table.test.ts pin the
// functions themselves.

const BANNER = "Synthetic demonstration data — not for official decisions.";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

function expected(state: string | null = null): MinistrySummary & { shown: number } {
  const shown = applyFilters(PARCELS, { ...EMPTY_FILTERS, state });
  return { ...summariseByMinistry(shown), shown: shown.length };
}

const ALL = expected();
const view = (over: Partial<MinistryView> = {}): MinistryView => ({ ...DEFAULT_MINISTRY_VIEW, ...over });
const share = (value: number | null) => (value === null ? "—" : formatPercent(value, 1));

/** The split as the bar's text shows it: "I 4.2 ha · U 1.9 ha". */
function splitText(f: MinistryFigures, unit: MinistryUnit): string {
  const parts = utilisationSplit(f, unit);
  if (parts.length === 0) return "None";
  return parts
    .map((p) => `${UTILISATION_LETTERS[p.utilisation]} ${unit === "ha" ? formatHectares(p.value) : p.value}`)
    .join(" · ");
}

/** What a row should read after its header cell. */
function expectedFigures(f: MinistryFigures, unit: MinistryUnit): string[] {
  return [String(f.parcels), formatHectares(f.ha), splitText(f, unit), share(shareInUnit(f, unit))];
}

function table(page: Page): Locator {
  return page.getByRole("table");
}

/** A ministry's link to the land register. Its name is for screen readers. */
function registerLink(page: Page, code: string): Locator {
  return page.getByRole("link", { name: new RegExp(`held by .* \\(${code}\\), open in the land register$`) });
}

/** Each figure cell's visible text, without the text written only for screen readers. */
async function figureCells(row: Locator): Promise<string[]> {
  return row.locator("td").evaluateAll((cells) =>
    cells.map((cell) =>
      Array.from(cell.querySelectorAll<HTMLElement>(".sr-only"))
        .reduce((text, hidden) => text.replace(hidden.innerText, ""), (cell as HTMLElement).innerText)
        .replace(/\s+/g, " ")
        .trim(),
    ),
  );
}

async function expectTable(page: Page, want: MinistrySummary & { shown: number }, v: MinistryView = DEFAULT_MINISTRY_VIEW) {
  const listed = ministryRowsShown(want.rows, v);
  await expect(page.getByRole("status")).toHaveText(
    `Showing ${listed.length} of ${want.rows.length} ministries · summarising ${want.shown} of ${PARCEL_COUNT} parcels`,
  );
  const bodyRows = table(page).locator("tbody tr");
  if (listed.length === 0) {
    await expect(bodyRows).toHaveCount(1);
    await expect(page.getByTestId("empty-ministries")).toBeVisible();
  } else {
    await expect(bodyRows).toHaveCount(listed.length);
    for (const [i, row] of listed.entries()) {
      const header = bodyRows.nth(i).getByRole("rowheader");
      await expect(header).toContainText(row.code);
      await expect(header).toContainText(row.nameEn);
      expect(await figureCells(bodyRows.nth(i)), row.code).toEqual(expectedFigures(row, v.unit));
    }
  }
  // The total row is last, whatever the sort or search, and is the total of every ministry.
  const totalRow = table(page).locator("tfoot tr");
  await expect(totalRow.getByRole("rowheader")).toHaveText("All ministries");
  expect(await figureCells(totalRow)).toEqual(expectedFigures(want.total, v.unit));
}

test("an administrator sees every ministry, largest area first, with split bars and a total row", async ({ page }) => {
  await page.goto("/admin/ministries");
  await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Land by ministry");
  await expect(page.getByText("Administrators only", { exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]')).toHaveText("Land by ministry");
  await expect((await mainNav(page)).getByRole("link", { name: "Land by ministry" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");

  expect(ALL.rows.length).toBeGreaterThanOrEqual(10);
  expect(ALL.total.parcels).toBe(PARCEL_COUNT);
  await expectTable(page, ALL);
  await expect(page.getByRole("columnheader", { name: /Hectares/ })).toHaveAttribute("aria-sort", "descending");
  await expect(table(page).locator("caption")).toContainText(
    `${ALL.rows.length} ministries · all states · ${PARCEL_COUNT} parcels, ${formatHectares(ALL.total.ha)}`,
  );
  // Every row and the total has a bar; the key names every part in words and letters.
  await expect(table(page).getByTestId("bar")).toHaveCount(ALL.rows.length + 1);
  const key = page.getByRole("list", { name: "Key to the bars" });
  for (const label of ["Idle (I)", "Underutilised (U)", "Utilised (T)", "Not recorded (N)"]) {
    await expect(key.getByText(label, { exact: true })).toBeVisible();
  }

  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test("the hectares/parcels toggle changes the bars and shares, and is kept in the URL", async ({ page }) => {
  await page.goto("/admin/ministries");
  const toggle = page.getByRole("group", { name: "Bars and shares in" });
  await toggle.getByText("Parcels", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Parcels" })).toBeChecked();
  await expect(page).toHaveURL(/\/admin\/ministries\?unit=parcels$/);
  await expect(page.getByRole("columnheader", { name: /Share of parcels/ })).toBeVisible();
  await expectTable(page, ALL, view({ unit: "parcels" }));

  await page.reload();
  await expect(page.getByRole("radio", { name: "Parcels" })).toBeChecked();
  await expectTable(page, ALL, view({ unit: "parcels" }));

  await toggle.getByText("Hectares", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Hectares" })).toBeChecked();
  await expect(page).toHaveURL(/\/admin\/ministries$/);
  await expect(page.getByRole("columnheader", { name: /Share of ha/ })).toBeVisible();
});

test("each column sorts both ways, in the URL, and the total row stays last", async ({ page }) => {
  await page.goto("/admin/ministries?unit=parcels");
  await page.getByRole("link", { name: /^Ministry/ }).click();
  await expect(page).toHaveURL(/\/admin\/ministries\?unit=parcels&sort=ministry&dir=asc$/);
  await expect(page.getByRole("columnheader", { name: /Ministry/ })).toHaveAttribute("aria-sort", "ascending");
  await expectTable(page, ALL, view({ unit: "parcels", sort: { key: "ministry", dir: "asc" } }));

  await page.getByRole("link", { name: /^By utilisation/ }).click();
  await expect(page).toHaveURL(/sort=utilisation&dir=desc$/);
  await expectTable(page, ALL, view({ unit: "parcels", sort: { key: "utilisation", dir: "desc" } }));

  // Wait for the first click's navigation before the second click: without it,
  // the second click can land on the old link and sort descending again.
  await page.getByRole("link", { name: /^Share of parcels/ }).click();
  await expect(page).toHaveURL(/sort=share&dir=desc$/);
  await page.getByRole("link", { name: /^Share of parcels/ }).click();
  await expect(page).toHaveURL(/sort=share&dir=asc$/);
  await expectTable(page, ALL, view({ unit: "parcels", sort: { key: "share", dir: "asc" } }));

  await page.reload();
  await expect(page.getByRole("columnheader", { name: /Share of parcels/ })).toHaveAttribute("aria-sort", "ascending");
});

test("the ministry search narrows the list but never the total", async ({ page }) => {
  await page.goto("/admin/ministries");
  await page.getByLabel("Find a ministry").fill("health");
  await expect(page).toHaveURL(/\/admin\/ministries\?q=health$/);
  const found = ministryRowsShown(ALL.rows, view({ q: "health" }));
  expect(found.map((r) => r.code)).toContain("KKM");
  await expectTable(page, ALL, view({ q: "health" }));

  await page.getByLabel("Find a ministry").fill("zzzz");
  await expect(page.getByTestId("empty-ministries")).toContainText("No ministries match these filters");
  await expectTable(page, ALL, view({ q: "zzzz" }));
  await page.getByTestId("empty-ministries").getByRole("link", { name: "clear filters" }).click();
  await expect(page).toHaveURL(/\/admin\/ministries$/);
  await expect(page.getByLabel("Find a ministry")).toHaveValue("");
});

test("typing a search of several words quickly keeps every character", async ({ page }) => {
  // The URL lags behind the box and holds the search trimmed; the box must
  // not snap back to an earlier value ("home") as the URL catches up.
  await page.goto("/admin/ministries");
  const box = page.getByLabel("Find a ministry");
  await hydrated(box);
  // About 20 keys a second: fast enough that the URL lands after the next key.
  await box.pressSequentially("home affairs", { delay: 50 });
  await expect(page).toHaveURL(/\/admin\/ministries\?q=home\+affairs$/);
  await expect(box).toHaveValue("home affairs");
  expect(ministryRowsShown(ALL.rows, view({ q: "home affairs" })).map((r) => r.code)).toEqual(["KDN"]);
  await expectTable(page, ALL, view({ q: "home affairs" }));
});

test("below 640 px the table scrolls inside its own region, with the ministry column fixed", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) >= 640, "phone only");
  await page.goto("/admin/ministries");
  const summary = page.getByTestId("table-summary");
  await summary.scrollIntoViewIfNeeded();
  await expect(summary).toBeInViewport({ ratio: 1 });
  const region = page.getByRole("region", { name: /Land by ministry, scrolls sideways/ });
  expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await table(page).locator("tbody tr").first().scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // The ministry column leaves room for the parcels beside it.
  await expect(table(page).locator("tbody tr").first().locator("td").first()).toBeInViewport({ ratio: 1 });

  const first = table(page).locator("tbody tr").first().getByRole("rowheader");
  const before = (await first.boundingBox())!.x;
  await region.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect.poll(async () => (await first.boundingBox())!.x).toBe(before);
  await expect(first).toBeInViewport();
  await expect(table(page).locator("tbody tr").first().locator("td").last()).toBeInViewport();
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
  // Only the state drop-down is offered here, listing the states in the data.
  await expect(page.getByRole("combobox")).toHaveCount(1);
  const select = page.getByRole("combobox", { name: "State or territory", exact: true });
  expect((await select.locator("option").allInnerTexts()).slice(1)).toEqual(FILTER_STATES);
  await select.selectOption(state);
  await expect(page).toHaveURL(/\/admin\/ministries\?state=Selangor$/);
  await expectTable(page, want);

  await page.reload();
  await expect(select).toHaveValue(state);
  await expectTable(page, want);

  // A ministry link keeps the state, so the register lists exactly the parcels counted.
  const row = want.rows[0]!;
  await registerLink(page, row.code).click();
  await expect(page).toHaveURL(`/land?${new URLSearchParams({ state, ministry: row.code })}`);
  expect(countMatching({ state, ministry: row.code })).toBe(row.parcels);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ state, ministry: row.code }));
});

test("each ministry links to the land register filtered to that ministry", async ({ page }) => {
  const row = ALL.rows[0]!;
  await page.goto("/admin/ministries");
  await registerLink(page, row.code).click();
  await expect(page).toHaveURL(`/land?ministry=${row.code}`);
  expect(countMatching({ ministry: row.code })).toBe(row.parcels);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ ministry: row.code }));
});

test("a state with no parcels shows the empty state and zero totals", async ({ page }) => {
  await page.goto("/admin/ministries?state=Nowhere");
  await expect(page.getByTestId("empty-state")).toContainText("No parcels match these filters");
  await expect(page.getByTestId("empty-ministries")).toContainText("No ministry has land here");
  await expectTable(page, expected("Nowhere"));
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  await page.getByTestId("empty-state").getByRole("link", { name: "clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/ministries$/);
  await expectTable(page, ALL);
});

test("other filter parameters in the URL are ignored", async ({ page }) => {
  await page.goto("/admin/ministries?ministry=KPM&utilisation=idle&hide=empty");
  await expectTable(page, ALL);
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
