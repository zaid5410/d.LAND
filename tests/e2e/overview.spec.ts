import { expect, test, type Page } from "@playwright/test";
import type { ParcelFilters } from "@/lib/filters";
import { formatHectaresNumber, formatPercent } from "@/lib/format";
import { MAP_CAPTION } from "@/lib/map";
import { OUTCOMES } from "@/lib/portfolio";
import { FILTER_STATES, countMatching, ESTIMATED_COUNT, overviewExpected, PARCEL_COUNT, registerStatus } from "./fixture";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Overview journey (tickets 14 and 29; ARCHITECTURE.md §10.2, §10.3, §10.5,
// §12.3), at 1280 px and 360 px. Runs against the seeded synthetic data
// (data/parcels.json). Expected figures come from that file through the same
// pure functions the page uses (./fixture.ts); their exact values are pinned
// by the unit tests (tests/overview.test.ts).


/** Below 640 px the Overview shows artboard 2: short labels, filters behind a button. */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640;

const mapMarkers = (page: Page) => page.locator('svg[aria-label^="Map of Malaysia"] [data-parcel-id]');
const unplacedNote = (page: Page) => page.getByText("Not on the map (location not recorded):");

/**
 * Waits until React has hydrated the dashboard (its own Suspense boundary).
 * A filter changed before then makes React drop the server HTML and render the
 * boundary afresh, so for a moment the old and the new figures are both in the
 * page; a test that reads a figure in that moment finds two.
 */
async function dashboardHydrated(page: Page) {
  await expect
    .poll(() => page.getByTestId("figure-parcels").evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))))
    .toBe(true);
}

/** Shows the filters: they sit behind the "Filters" button below 640 px. Waits for the dashboard first. */
async function openFilters(page: Page) {
  await dashboardHydrated(page);
  if (!isPhone(page)) return;
  const button = page.getByRole("button", { name: /^Filters · / });
  await expect(async () => {
    if ((await button.getAttribute("aria-expanded")) === "true") return;
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
  }).toPass();
}

/** The key figures, the next steps, the pathway bars and utilisation by area all match `filters`. */
async function expectPage(page: Page, filters: Partial<ParcelFilters> = {}) {
  const e = overviewExpected(filters);
  const phone = isPhone(page);

  for (const f of e.figures) {
    // innerText: only the text shown at this width (short below 640 px).
    const tile = page.getByTestId(`figure-${f.id}`);
    await expect
      .poll(() => tile.innerText())
      .toBe([phone ? f.shortLabel : f.label, `${f.value}${f.valueSuffix ? ` ${f.valueSuffix}` : ""}`, phone ? f.shortNote : f.note].join("\n"));
  }

  for (const s of e.steps) {
    const step = page.getByTestId(`${phone ? "next-mobile" : "next"}-${s.id}`);
    await expect.poll(() => step.innerText()).toContain(s.value);
    await expect.poll(() => step.innerText()).toContain(phone ? s.shortText : s.text);
    const link = step.getByRole("link");
    if (s.href === null) await expect(link).toHaveCount(0);
    else await expect(link).toHaveAttribute("href", s.href);
  }

  for (const outcome of OUTCOMES) {
    await expect(page.getByTestId(`pathway-${outcome}`).locator("strong")).toHaveText(
      `${e.summary.pathwayBreakdown[outcome]} of ${e.shown}`,
    );
  }

  for (const u of e.utilisation.rows) {
    const cells = page.getByTestId(`util-${u.utilisation}`).locator("td");
    await expect(cells).toHaveText([String(u.parcels), formatHectaresNumber(u.ha), formatPercent(u.share)]);
  }

  await expect(mapMarkers(page)).toHaveCount(e.placed);
  return e;
}

test("shows the key figures, next steps, map, pathways and utilisation for every parcel", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  // Ticket 36: the estimated lots are counted apart from the synthetic parcels.
  await expect(
    page.getByText(`${PARCEL_COUNT - ESTIMATED_COUNT} synthetic parcels and ${ESTIMATED_COUNT} estimated lots of federal land, across`),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Next steps to review" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Suggested pathway" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Utilisation by area" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Utilisation by area and parcels" })).toBeVisible();

  const all = await expectPage(page);
  // The four prompts approved on the canvas, each with a count from the data.
  expect(all.steps.map((s) => s.id)).toEqual(["no_eligible_options", "missing_evidence", "top_states", "action_tracker"]);
  expect(Number(all.steps[3]!.value)).toBe(PARCEL_COUNT);

  // State map (ticket 28; tests/e2e/map.spec.ts covers it in full).
  await expect(page.getByText(MAP_CAPTION, { exact: true })).toBeVisible();
  for (const id of all.unplaced) await expect(unplacedNote(page)).toContainText(id);
  if (all.unplacedEstimated > 0) await expect(unplacedNote(page)).toContainText(`${all.unplacedEstimated} estimated lots, which have no location`);

  // Parts the redesign removed (ticket 29) stay removed.
  await expect(page.getByRole("list", { name: "Decision process" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Risk flags needing attention" })).toHaveCount(0);
  await expect(page.getByLabel("Search by ID, district or ministry")).toHaveCount(0);
});

test("at 1280 px the filters sit beside the heading, in one row, as on artboard 1", async ({ page }) => {
  // Ticket 32: at 1280 px they used to drop below the heading.
  test.skip((page.viewportSize()?.width ?? 0) < 1280, "artboard 1 is the 1280 px layout");
  await page.goto("/");
  // The key figures and filters render on the client: wait for them before measuring (boundingBox does not wait).
  await expect(page.getByTestId("figure-parcels")).toBeVisible();
  await expect(page.getByLabel("Observed utilisation", { exact: true })).toBeVisible();
  const heading = await page.getByRole("heading", { level: 1, name: "Overview" }).boundingBox();
  const figures = await page.getByTestId("figure-parcels").boundingBox();
  const boxes = await Promise.all(
    ["State", "Ministry", "Observed utilisation"].map((label) => page.getByLabel(label, { exact: true }).boundingBox()),
  );
  expect(heading).not.toBeNull();
  expect(figures).not.toBeNull();
  for (const box of boxes) {
    expect(box).not.toBeNull();
    // To the right of the heading, and in the header, above the key figures.
    expect(box!.x).toBeGreaterThan(heading!.x + heading!.width);
    expect(box!.y + box!.height).toBeLessThan(figures!.y);
  }
  // One row: the three drop-downs share a top edge.
  expect(new Set(boxes.map((box) => Math.round(box!.y))).size).toBe(1);
});

test("a filter updates the URL, figures, next steps and map together, and survives a reload", async ({ page }) => {
  await page.goto("/");
  await openFilters(page);
  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/\?ministry=KPM$/);

  const kpm = overviewExpected({ ministry: "KPM" });
  expect(kpm.shown).toBeGreaterThan(1);
  expect(kpm.shown).toBeLessThan(PARCEL_COUNT);
  const check = async () => {
    await expect(page.getByRole("status")).toHaveText(`Showing ${kpm.shown} of ${PARCEL_COUNT} parcels`);
    await expectPage(page, { ministry: "KPM" });
    await expect(unplacedNote(page)).toContainText("DL-SBH-010");
  };
  await check();

  await page.reload();
  await openFilters(page);
  await expect(page.getByLabel("Ministry")).toHaveValue("KPM");
  if (isPhone(page)) await expect(page.getByRole("button", { name: "Filters · 1 applied" })).toBeVisible();
  await check();

  // No KPM parcel is in use, so this combination matches nothing.
  expect(countMatching({ ministry: "KPM", utilisation: ["utilised"] })).toBe(0);
  await page.getByLabel("Observed utilisation").selectOption("utilised");
  await expect(page).toHaveURL(/\?ministry=KPM&utilisation=utilised$/);
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
  await expectPage(page, { ministry: "KPM", utilisation: ["utilised"] });

  await page.getByRole("link", { name: "Clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await openFilters(page);
  await expect(page.getByRole("status")).toHaveText(`Showing ${PARCEL_COUNT} of ${PARCEL_COUNT} parcels`);
  await expect(page.getByLabel("Ministry")).toHaveValue("");
});

test("the Gate 1 prompt opens the land register filtered to exactly the parcels counted", async ({ page }) => {
  await page.goto("/?ministry=KPM");
  const step = overviewExpected({ ministry: "KPM" }).steps[0]!;
  expect(step.href).toBe("/land?ministry=KPM&review=no_eligible_options");
  await page.getByTestId(`${isPhone(page) ? "next-mobile" : "next"}-no_eligible_options`).getByRole("link").click();
  await expect(page).toHaveURL(/\/land\?ministry=KPM&review=no_eligible_options$/);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ ministry: "KPM", review: "no_eligible_options" }));
  expect(registerStatus({ ministry: "KPM", review: "no_eligible_options" })).toMatch(new RegExp(`^Showing ${step.value} of `));
  await expect(page.getByRole("list", { name: "Active filters" })).toContainText("Review: No option eligible at Gate 1");

  // The review filter has no drop-down, so its chip removes it, keeping the rest.
  await page.getByRole("link", { name: "Remove filter: No option eligible at Gate 1" }).click();
  await expect(page).toHaveURL(/\/land\?ministry=KPM$/);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ ministry: "KPM" }));
});

test("the other prompts open the missing-evidence list, the summary by state and the action tracker", async ({ page }) => {
  const prefix = (p: Page) => (isPhone(p) ? "next-mobile" : "next");
  const missing = overviewExpected().steps[1]!;

  await page.goto("/");
  await page.getByTestId(`${prefix(page)}-missing_evidence`).getByRole("link").click();
  await expect(page).toHaveURL(/\/land\?review=missing_evidence$/);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ review: "missing_evidence" }));
  expect(registerStatus({ review: "missing_evidence" })).toMatch(new RegExp(`^Showing ${missing.value} of `));

  await page.goto("/");
  await page.getByTestId(`${prefix(page)}-top_states`).getByRole("link").click();
  await expect(page).toHaveURL(/\/states$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Idle and underutilised land by state");

  await page.goto("/");
  await page.getByTestId(`${prefix(page)}-action_tracker`).getByRole("link").click();
  await expect(page).toHaveURL(/\/actions$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Action tracker");
});

test("filters can be operated with the keyboard", async ({ page }) => {
  await page.goto("/");
  await dashboardHydrated(page);
  if (isPhone(page)) {
    // The "Filters" button opens them from the keyboard too.
    const button = page.getByRole("button", { name: /^Filters · / });
    await expect.poll(() => button.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps")))).toBe(true);
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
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
  await expect(page.getByRole("status")).toHaveText(`Showing ${countMatching({ state: first })} of ${PARCEL_COUNT} parcels`);
  await expectPage(page, { state: first });
});

test("a linked filter for a value not in the data shows the empty state", async ({ page }) => {
  await page.goto("/?state=Nowhere");
  await openFilters(page);
  await expect(page.getByLabel("State", { exact: true })).toHaveValue("Nowhere");
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
});

test("the page uses no approval wording", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("figure-parcels")).toContainText(String(PARCEL_COUNT));
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});
