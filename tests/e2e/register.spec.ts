import { expect, test, type Page } from "@playwright/test";
import { countMatching, PARCEL_COUNT, PARCEL_IDS_BY_ID } from "./fixture";

// Land register journey (ticket 15; ARCHITECTURE.md §10.1, §10.2, §11, §12.3).
// Runs against the seeded synthetic data (data/parcels.json), at 1280 px and
// at 360 px (playwright.config.ts). Expected counts are taken from that file
// (./fixture.ts), so they follow the data (ticket 23).

const BANNED = /\b(approved|recommended action|savings|live)\b/i;
const BANNER = "Synthetic demonstration data — not for official decisions.";

const table = (page: Page) => page.getByRole("table");
const bodyRows = (page: Page) => table(page).locator("tbody tr");
const panel = (page: Page) => page.getByRole("complementary", { name: /^DL-/ });

async function expectCommon(page: Page) {
  await expect(page.getByText(BANNER)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
}

test("lists every parcel and selects the first one", async ({ page }) => {
  await page.goto("/land");
  await expect(page.getByRole("heading", { level: 1, name: "Land register" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(`Showing ${PARCEL_COUNT} of ${PARCEL_COUNT} parcels`);
  await expect(bodyRows(page)).toHaveCount(PARCEL_COUNT);

  // Accessible table: caption, column and row headers.
  await expect(table(page).locator("caption")).toHaveText(
    `${PARCEL_COUNT} synthetic parcels · area in hectares · suggested pathway is advisory`,
  );
  await expect(table(page).locator("thead th[scope=col]")).toHaveCount(7);
  await expect(table(page).locator("tbody th[scope=row]")).toHaveCount(PARCEL_COUNT);

  // Rows are computed by the engine from the data.
  const wpk = bodyRows(page).filter({ hasText: "DL-WPK-002" });
  await expect(wpk).toContainText("W.P. Kuala Lumpur · Kepong");
  await expect(wpk).toContainText("2.8");
  await expect(wpk).toContainText("Further review");
  await expect(wpk).toContainText("Blocked at Gate 1");

  // With nothing selected, the first row (parcels are in ID order, §9.5) is.
  expect(PARCEL_IDS_BY_ID[0]).toBe("DL-JHR-004");
  await expect(table(page).locator("tbody th").first()).toHaveText(/^DL-JHR-004/);
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("DL-JHR-004");
  await expect(page.getByRole("link", { name: "DL-JHR-004 — show details" })).toHaveAttribute("aria-current", "true");

  await expectCommon(page);
});

test("the detail panel shows the selected parcel's facts, verification status and evidence", async ({ page }) => {
  await page.goto("/land?parcel=DL-SEL-001");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("DL-SEL-001");
  await expect(panel(page)).toContainText("Petaling, Selangor · KPM");
  await expect(panel(page)).toContainText("4.2 ha");
  await expect(panel(page)).toContainText("Verification status: evidence recorded for all Gate 1 checks");
  await expect(panel(page)).toContainText("4 options assessed · 3 eligible · 1 restricted (consider disposal)");
  await expect(panel(page)).toContainText("synthetic, not a JPPH valuation");
  const evidence = panel(page).getByRole("list", { name: "Evidence (6)" });
  await expect(evidence.getByRole("listitem")).toHaveCount(6);
  await expect(evidence).toContainText("E1 · Title search extract for DL-SEL-001");
  await expect(evidence).toContainText("JKPTG land record (simulated) · as of 12 Sep 2026");
  await expect(panel(page).getByRole("link", { name: "Assess options" })).toHaveAttribute(
    "href",
    "/assessment/DL-SEL-001",
  );
  await expectCommon(page);
});

test("selecting a row opens its evidence, moves focus there, and survives a reload", async ({ page }) => {
  await page.goto("/land");
  await page.getByRole("link", { name: "DL-PNG-006 — show details" }).click();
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

test("search and filters narrow the table, keep the selection, and survive a reload", async ({ page }) => {
  await page.goto("/land?parcel=DL-KDH-003");
  await page.getByLabel("Ministry", { exact: true }).selectOption("KPM");
  await expect(page).toHaveURL(/\/land\?ministry=KPM&parcel=DL-KDH-003$/);
  await expect(bodyRows(page)).toHaveCount(countMatching({ ministry: "KPM" }));
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("DL-KDH-003");

  await page.getByLabel("Search by ID, district, state or ministry").fill("Kota");
  await expect(page).toHaveURL(/\/land\?ministry=KPM&q=Kota&parcel=DL-KDH-003$/);
  expect(countMatching({ ministry: "KPM", q: "Kota" })).toBe(1);
  await expect(page.getByRole("status")).toHaveText(`Showing 1 of ${PARCEL_COUNT} parcels matching “Kota”`);
  await expect(bodyRows(page)).toHaveCount(1);
  // The parcel in the URL is filtered out, so the first parcel shown is selected.
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("DL-SBH-010");
  await expect(page.getByRole("list", { name: "Active filters" }).getByRole("listitem")).toHaveText([
    "Search: Kota",
    "Ministry: KPM",
  ]);

  await page.reload();
  await expect(page.getByLabel("Ministry", { exact: true })).toHaveValue("KPM");
  await expect(page.getByLabel("Search by ID, district, state or ministry")).toHaveValue("Kota");
  await expect(bodyRows(page)).toHaveCount(1);
  await expect(table(page).locator("caption")).toContainText(`1 of ${PARCEL_COUNT} synthetic parcels`);
});

test("the empty state appears, and clearing filters restores the list", async ({ page }) => {
  await page.goto("/land?state=Johor&ministry=KKM&utilisation=idle&q=Kuching");
  await expect(page.getByRole("status")).toHaveText(`Showing 0 of ${PARCEL_COUNT} parcels matching “Kuching”`);
  await expect(page.getByRole("table")).toHaveCount(0);

  const empty = page.getByRole("region", { name: "No parcels match these filters" });
  await expect(empty).toBeVisible();
  await expect(empty).toContainText(`None of the ${PARCEL_COUNT} synthetic parcels match all four filters.`);
  await expect(page.getByRole("list", { name: "Active filters" }).getByRole("listitem")).toHaveCount(4);
  await expectCommon(page);

  await empty.getByRole("link", { name: "Clear all filters" }).click();
  await expect(page).toHaveURL(/\/land$/);
  await expect(bodyRows(page)).toHaveCount(PARCEL_COUNT);
  await expect(page.getByLabel("Search by ID, district, state or ministry")).toHaveValue("");
  await expect(page.getByRole("list", { name: "Active filters" })).toHaveCount(0);
});

test("each row links to its assessment and scenarios", async ({ page }) => {
  await page.goto("/land");
  await expect(page.getByRole("link", { name: "Scenarios for DL-SEL-001" })).toHaveAttribute(
    "href",
    "/scenarios/DL-SEL-001",
  );
  await page.getByRole("link", { name: "Assess DL-WPK-002" }).click();
  await expect(page).toHaveURL(/\/assessment\/DL-WPK-002$/);
});

test("the table scrolls inside a labelled region on narrow screens", async ({ page }) => {
  await page.goto("/land");
  const region = page.getByRole("region", { name: "Parcel table, scrolls sideways on small screens" });
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute("tabindex", "0");
  const viewport = page.viewportSize();
  const { scrollWidth, clientWidth } = await region.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  if (viewport && viewport.width <= 360) expect(scrollWidth).toBeGreaterThan(clientWidth);
  // The page itself never scrolls sideways.
  const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(pageOverflow).toBeLessThanOrEqual(0);

  // Keyboard: Tab from the search box reaches the filters.
  await page.getByLabel("Search by ID, district, state or ministry").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("State", { exact: true })).toBeFocused();
});
