import { expect, test, type Page } from "@playwright/test";
import { MAP_CAPTION } from "@/lib/map";
import type { KeyFigure, NextStep, PathwayBar, UtilisationRow } from "@/lib/overview";
import { formatHectaresNumber } from "@/lib/format";
import { FILTER_STATES, countMatching, overviewExpected, PARCEL_COUNT } from "./fixture";

// Overview journey (tickets 14 and 29; ARCHITECTURE.md §10.2, §10.5, §12.3).
// Runs at 1280 px and 360 px against the seeded synthetic data
// (data/parcels.json). Expected figures come from the same pure functions the
// page uses (./fixture.ts), so they follow the data; their exact values are
// pinned by the unit tests (tests/overview.test.ts).

const BANNED = /\b(approved|recommended action|savings|live)\b/i;

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640;

/** On a phone the filters fold away behind a button; open them. */
async function openFilters(page: Page) {
  if (!isPhone(page)) return;
  const toggle = page.getByRole("button", { name: /^Filters · / });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

const figuresRegion = (page: Page) => page.getByRole("region", { name: "Key figures" });
const nextRegion = (page: Page) => page.getByRole("region", { name: "Next steps to review" });
const mapMarkers = (page: Page) => page.locator('svg[aria-label^="Map of Malaysia"] [data-parcel-id]');
const unplacedNote = (page: Page) => page.getByText("Not on the map (location not recorded):");

async function expectFigures(page: Page, figures: readonly KeyFigure[]) {
  const tiles = figuresRegion(page).locator(":scope > div");
  await expect(tiles).toHaveCount(figures.length);
  for (const [i, f] of figures.entries()) {
    const tile = tiles.nth(i);
    await expect(tile.locator(":scope > span").nth(0)).toHaveText(f.label);
    await expect(tile.locator(":scope > span").nth(1)).toHaveText(f.valueSuffix ? `${f.value} ${f.valueSuffix}` : f.value);
    await expect(tile.locator(":scope > span").nth(2)).toHaveText(f.note);
  }
}

async function expectSteps(page: Page, steps: readonly NextStep[]) {
  for (const step of steps) {
    const item = page.getByTestId(`next-${step.key}`);
    await expect(item).toContainText(step.value);
    await expect(item).toContainText(step.text);
    await expect(item.getByRole("link", { name: step.linkText })).toHaveAttribute("href", step.href);
  }
}

async function expectBreakdowns(page: Page, pathways: readonly PathwayBar[], utilisation: readonly UtilisationRow[]) {
  const pathwayRegion = page.getByRole("region", { name: "Suggested pathway" });
  for (const [i, bar] of pathways.entries()) {
    await expect(pathwayRegion.getByRole("listitem").nth(i)).toHaveText(`${bar.label}${bar.count}`);
  }
  const table = page.getByRole("table", { name: "Utilisation by area and parcels" });
  for (const row of utilisation) {
    await expect(table.getByRole("row", { name: new RegExp(`^${row.label} `) })).toHaveText(
      `${row.label}${row.parcels}${formatHectaresNumber(row.ha)}${row.share}`,
    );
  }
}

const ALL = overviewExpected();
const SHOWING_ALL = `Showing ${PARCEL_COUNT} of ${PARCEL_COUNT} parcels`;

test("shows the figures, next steps, map and breakdowns calculated from every parcel", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expectFigures(page, ALL.figures);
  await expectSteps(page, ALL.steps);
  await expectBreakdowns(page, ALL.pathways, ALL.utilisation);

  // State map (ticket 28; tests/e2e/map.spec.ts covers it in full): a marker
  // per located parcel; parcels without a location listed under it.
  await expect(page.getByText(MAP_CAPTION, { exact: true })).toBeVisible();
  await expect(mapMarkers(page)).toHaveCount(ALL.placed);
  for (const id of ALL.unplaced) await expect(unplacedNote(page)).toContainText(id);

  await openFilters(page);
  await expect(page.getByRole("status").filter({ hasText: "Showing" })).toHaveText(SHOWING_ALL);
});

test("a filter changes the figures, next steps, map and breakdowns together, and survives a reload", async ({ page }) => {
  await page.goto("/");
  await openFilters(page);
  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/\?ministry=KPM$/);

  const kpm = overviewExpected({ ministry: "KPM" });
  expect(kpm.shown).toBeGreaterThan(1);
  expect(kpm.shown).toBeLessThan(PARCEL_COUNT);
  // The figures really change, so the check below proves they follow the filter.
  expect(kpm.figures).not.toEqual(ALL.figures);
  expect(kpm.steps.map((s) => s.value)).not.toEqual(ALL.steps.map((s) => s.value));

  const check = async () => {
    await expectFigures(page, kpm.figures);
    await expectSteps(page, kpm.steps);
    await expectBreakdowns(page, kpm.pathways, kpm.utilisation);
    await expect(mapMarkers(page)).toHaveCount(kpm.placed);
    await openFilters(page);
    await expect(page.getByRole("status").filter({ hasText: "Showing" })).toHaveText(
      `Showing ${kpm.shown} of ${PARCEL_COUNT} parcels`,
    );
  };
  await check();

  await page.reload();
  await openFilters(page);
  await expect(page.getByLabel("Ministry")).toHaveValue("KPM");
  if (isPhone(page)) await expect(page.getByRole("button", { name: /^Filters · 1 applied/ })).toBeVisible();
  await check();

  // No KPM parcel is in use, so this combination matches nothing.
  expect(countMatching({ ministry: "KPM", utilisation: "utilised" })).toBe(0);
  await page.getByLabel("Observed utilisation").selectOption("utilised");
  await expect(page).toHaveURL(/\?ministry=KPM&utilisation=utilised$/);
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
  await expectFigures(page, overviewExpected({ ministry: "KPM", utilisation: "utilised" }).figures);
  await expect(mapMarkers(page)).toHaveCount(0);

  await page.getByRole("link", { name: "Clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expectFigures(page, ALL.figures);
});

test("a next step opens the land register filtered to exactly the parcels it counts", async ({ page }) => {
  await page.goto("/?ministry=KPM");
  const kpm = overviewExpected({ ministry: "KPM" });
  const step = kpm.steps.find((s) => s.key === "no_eligible_options")!;
  expect(Number(step.value)).toBeGreaterThan(0);

  await nextRegion(page).getByRole("link", { name: step.linkText }).click();
  await expect(page).toHaveURL(/\/land\?ministry=KPM&review=no_eligible_options$/);
  await expect(page.getByRole("status").filter({ hasText: "Showing" })).toHaveText(
    `Showing ${step.value} of ${PARCEL_COUNT} parcels`,
  );
  const chips = page.getByRole("list", { name: "Active filters" });
  await expect(chips).toContainText("Review: No option eligible at Gate 1");

  // The review filter has no control on the register's filter bar, so it can be removed on its own.
  await chips.getByRole("link", { name: "Remove filter: No option eligible at Gate 1" }).click();
  await expect(page).toHaveURL(/\/land\?ministry=KPM$/);
  await expect(page.getByRole("status").filter({ hasText: "Showing" })).toHaveText(
    `Showing ${kpm.shown} of ${PARCEL_COUNT} parcels`,
  );
});

test("the other next steps open the summary by state and the action tracker", async ({ page }) => {
  await page.goto("/");
  await nextRegion(page).getByRole("link", { name: "Compare states" }).click();
  await expect(page).toHaveURL(/\/states$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Idle and underutilised land by state");

  await page.goto("/");
  await nextRegion(page).getByRole("link", { name: "Open the action tracker" }).click();
  await expect(page).toHaveURL(/\/actions$/);
});

test("filters can be operated with the keyboard", async ({ page }) => {
  await page.goto("/");
  if (isPhone(page)) {
    const toggle = page.getByRole("button", { name: "Filters · none applied" });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
  const state = page.getByLabel("State", { exact: true });
  // Wait until React has hydrated the select: a key press before then changes
  // the value without running the filter's change handler (flaky under load).
  await expect
    .poll(() => state.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))))
    .toBe(true);
  await state.focus();
  await page.keyboard.press("ArrowDown");
  // The first state in the list.
  const first = FILTER_STATES[0]!;
  await expect(page).toHaveURL(new RegExp(`\\?state=${encodeURIComponent(first).replace(/[.+]/g, "\\$&")}$`));
  await expect(page.getByRole("status").filter({ hasText: "Showing" })).toHaveText(
    `Showing ${countMatching({ state: first })} of ${PARCEL_COUNT} parcels`,
  );
});

test("on a phone the filters fold away and say how many are applied", async ({ page }) => {
  test.skip(!isPhone(page), "The filters only fold away below 640 px.");
  await page.goto("/?state=Johor&ministry=KPM");
  const toggle = page.getByRole("button", { name: "Filters · 2 applied" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Ministry")).toBeHidden();
  await toggle.click();
  await expect(page.getByLabel("Ministry")).toHaveValue("KPM");
  // Key figures sit two to a row.
  const tiles = figuresRegion(page).locator(":scope > div");
  const [a, b] = [await tiles.nth(0).boundingBox(), await tiles.nth(1).boundingBox()];
  expect(a!.y).toBe(b!.y);
  // Nothing scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("a linked filter for a value not in the data shows the empty state", async ({ page }) => {
  await page.goto("/?state=Nowhere");
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
  await openFilters(page);
  await expect(page.getByLabel("State", { exact: true })).toHaveValue("Nowhere");
});

test("the page uses no approval wording", async ({ page }) => {
  await page.goto("/");
  await expectFigures(page, ALL.figures);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});
