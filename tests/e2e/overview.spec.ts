import { expect, test, type Page } from "@playwright/test";

// Overview journey (ticket 14; ARCHITECTURE.md §10.2, §10.5, §12.3). Runs
// against the seeded synthetic data (data/parcels.json).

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

test("shows figures, map and flags calculated from all 12 parcels", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Federal land portfolio overview" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Showing 12 of 12 parcels");

  await expectTile(page, "Synthetic parcels", "12", "All 12 in the data");
  await expectTile(page, "Total area", "66.5 ha");
  await expectTile(page, "Annual holding cost", "RM 856,000", "Across 11 of 12 parcels; 1 not recorded");
  await expectTile(page, "Ready for review", "6");
  await expectTile(page, "Further review", "6");
  await expectTile(page, "Gate 1 issues", "5", "3 restricted · 3 need verification");

  // Map: 11 markers with numbers, 1 parcel without a location listed beside it.
  await expect(page.getByText(CAPTION, { exact: true })).toBeVisible();
  await expect(mapMarkers(page)).toHaveCount(11);
  const unplaced = page.getByRole("list", { name: "Parcels with location not recorded" });
  await expect(unplaced.getByRole("listitem")).toHaveCount(1);
  await expect(unplaced).toContainText("DL-SBH-010");
  await expect(page.getByRole("list", { name: "Map key" }).getByRole("listitem")).toHaveCount(11);

  // Pathway breakdown reconciles to the parcels shown.
  await expect(page.getByText("Counts reconcile to the 12 parcels shown.")).toBeVisible();

  // Risk flags link to each parcel's assessment.
  const risks = page.getByRole("region", { name: "Risk flags needing attention" });
  await expect(risks).toContainText("10 flags across 8 parcels");
  await expect(risks).toContainText("Repurpose and Lease / shared use both score 72");
  await risks.getByRole("link", { name: "View assessment for DL-PHG-007" }).click();
  await expect(page).toHaveURL(/\/assessment\/DL-PHG-007$/);
});

test("a filter updates the URL, tiles, map and flags together, and survives a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/\?ministry=KPM$/);

  const check = async () => {
    await expect(page.getByRole("status")).toHaveText("Showing 3 of 12 parcels");
    await expectTile(page, "Synthetic parcels", "3", "Filtered from 12");
    await expectTile(page, "Total area", "13.6 ha");
    await expect(mapMarkers(page)).toHaveCount(2);
    await expect(page.getByRole("list", { name: "Parcels with location not recorded" })).toContainText("DL-SBH-010");
    await expect(page.getByText("Counts reconcile to the 3 parcels shown.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Risk flags needing attention" })).toContainText("3 flags across 3 parcels");
  };
  await check();

  await page.reload();
  await expect(page.getByLabel("Ministry")).toHaveValue("KPM");
  await check();

  await page.getByLabel("Observed utilisation").selectOption("utilised");
  await expect(page).toHaveURL(/\?ministry=KPM&utilisation=utilised$/);
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
  await expectTile(page, "Synthetic parcels", "0");
  await expect(mapMarkers(page)).toHaveCount(0);

  await page.getByRole("link", { name: "Clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("status")).toHaveText("Showing 12 of 12 parcels");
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
  await expect(page).toHaveURL(/\?state=/);
  await expect(page.getByRole("status")).toHaveText("Showing 1 of 12 parcels");
});

test("a linked filter for a value not in the data shows the empty state", async ({ page }) => {
  await page.goto("/?state=Nowhere");
  await expect(page.getByLabel("State")).toHaveValue("Nowhere");
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
});

test("the page uses no approval wording", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Showing 12 of 12 parcels");
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});
