import { expect, test, type Page } from "@playwright/test";
import { FILTER_STATES, countMatching, overviewExpected, PARCEL_COUNT } from "./fixture";

// Overview journey (ticket 14; ARCHITECTURE.md §10.2, §10.5, §12.3). Runs
// against the seeded synthetic data (data/parcels.json). Expected counts are
// taken from that file (./fixture.ts), so they follow the data (ticket 23).

const BANNED = /\b(approved|recommended action|savings|live)\b/i;
const CAPTION = "Schematic, illustrative locations — not parcel boundaries.";

function tile(page: Page, label: string) {
  return page.getByRole("region", { name: "Key figures" }).locator("div", { has: page.getByText(label, { exact: true }) });
}

async function expectTile(page: Page, label: string, value: string, note?: string) {
  const t = tile(page, label);
  await expect(t.locator("span").nth(1)).toHaveText(value);
  if (note) await expect(t.locator("span").nth(2)).toHaveText(note);
}

const mapMarkers = (page: Page) => page.locator("svg[role=img] g[data-parcel-id]");

async function expectTiles(page: Page, tiles: ReturnType<typeof overviewExpected>["tiles"]) {
  for (const t of tiles) await expectTile(page, t.label, t.value, t.note);
}

const ALL = overviewExpected();
const SHOWING_ALL = `Showing ${PARCEL_COUNT} of ${PARCEL_COUNT} parcels`;

test("shows figures, map and flags calculated from every parcel", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Federal land portfolio overview" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(SHOWING_ALL);

  await expectTile(page, "Synthetic parcels", String(PARCEL_COUNT), `All ${PARCEL_COUNT} in the data`);
  await expectTiles(page, ALL.tiles);

  // Map: a numbered marker per located parcel; parcels without a location listed beside it.
  await expect(page.getByText(CAPTION, { exact: true })).toBeVisible();
  await expect(mapMarkers(page)).toHaveCount(ALL.placed);
  const unplaced = page.getByRole("list", { name: "Parcels with location not recorded" });
  await expect(unplaced.getByRole("listitem")).toHaveCount(ALL.unplaced.length);
  await expect(unplaced).toContainText("DL-SBH-010");
  await expect(page.getByRole("list", { name: "Map key" }).getByRole("listitem")).toHaveCount(ALL.placed);
  // Every state and federal territory is on the map (W.P. Labuan on the Borneo side).
  await expect(page.locator('svg[role=img] g[data-parcel-id^="DL-LBN-"]')).not.toHaveCount(0);

  // Pathway breakdown reconciles to the parcels shown.
  await expect(page.getByText(`Counts reconcile to the ${PARCEL_COUNT} parcels shown.`)).toBeVisible();

  // Risk flags link to each parcel's assessment.
  const risks = page.getByRole("region", { name: "Risk flags needing attention" });
  await expect(risks).toContainText(ALL.riskText);
  await expect(risks).toContainText("Repurpose and Lease / shared use both score 72");
  await risks.getByRole("link", { name: "View assessment for DL-PHG-007" }).click();
  await expect(page).toHaveURL(/\/assessment\/DL-PHG-007$/);
});

test("a filter updates the URL, tiles, map and flags together, and survives a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/\?ministry=KPM$/);

  const kpm = overviewExpected({ ministry: "KPM" });
  expect(kpm.shown).toBeGreaterThan(1);
  expect(kpm.shown).toBeLessThan(PARCEL_COUNT);
  const check = async () => {
    await expect(page.getByRole("status")).toHaveText(`Showing ${kpm.shown} of ${PARCEL_COUNT} parcels`);
    await expectTile(page, "Synthetic parcels", String(kpm.shown), `Filtered from ${PARCEL_COUNT}`);
    await expectTiles(page, kpm.tiles);
    await expect(mapMarkers(page)).toHaveCount(kpm.placed);
    await expect(page.getByRole("list", { name: "Parcels with location not recorded" })).toContainText("DL-SBH-010");
    await expect(page.getByText(`Counts reconcile to the ${kpm.shown} parcels shown.`)).toBeVisible();
    await expect(page.getByRole("region", { name: "Risk flags needing attention" })).toContainText(kpm.riskText);
  };
  await check();

  await page.reload();
  await expect(page.getByLabel("Ministry")).toHaveValue("KPM");
  await check();

  // No KPM parcel is in use, so this combination matches nothing.
  expect(countMatching({ ministry: "KPM", utilisation: "utilised" })).toBe(0);
  await page.getByLabel("Observed utilisation").selectOption("utilised");
  await expect(page).toHaveURL(/\?ministry=KPM&utilisation=utilised$/);
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
  await expectTile(page, "Synthetic parcels", "0");
  await expect(mapMarkers(page)).toHaveCount(0);

  await page.getByRole("link", { name: "Clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("status")).toHaveText(SHOWING_ALL);
  await expect(page.getByLabel("Ministry")).toHaveValue("");
});

test("filters can be operated with the keyboard", async ({ page }) => {
  await page.goto("/");
  const state = page.getByLabel("State");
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
});

test("a linked filter for a value not in the data shows the empty state", async ({ page }) => {
  await page.goto("/?state=Nowhere");
  await expect(page.getByLabel("State")).toHaveValue("Nowhere");
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
});

test("the page uses no approval wording", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText(SHOWING_ALL);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});
