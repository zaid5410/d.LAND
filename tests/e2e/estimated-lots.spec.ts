import { expect, test, type Page } from "@playwright/test";
import { BANNER_LEARNING_NOTE } from "@/components/layout/synthetic-banner";
import { ESTIMATE_LABEL, estimateNote } from "@/lib/estimates";
import { ESTIMATED_COUNT, PARCEL_COUNT, REGISTER, registerStatus } from "./fixture";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// The estimated lots (ticket 36, D25; ARCHITECTURE.md §10.2): the idle lots
// behind the two learning figures, listed as parcels built from the figures'
// totals. Runs at 1280 px and 360 px, signed in as the test user. Expected
// counts come from data/parcels.json through the page's own functions.

const KL = "W.P. Kuala Lumpur";
const KL_SHOWN = REGISTER.filter((p) => p.state === KL);
const KL_ESTIMATED = KL_SHOWN.filter((p) => p.estimateOf !== null);

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640;
const rows = (page: Page) =>
  isPhone(page)
    ? page.getByRole("list", { name: "Parcel cards" }).getByRole("listitem")
    : page.getByRole("table").locator("tbody tr");
const withoutDisclaimer = (t: string) => t.replace(/not for official use/g, "");

test("the data counts match the ticket: 109 parcels, 69 estimated, 17 in Kuala Lumpur of which 15 estimated", () => {
  expect(PARCEL_COUNT).toBe(109);
  expect(ESTIMATED_COUNT).toBe(69);
  expect(KL_SHOWN).toHaveLength(17);
  expect(KL_ESTIMATED).toHaveLength(15);
});

test("the register in Kuala Lumpur lists the estimated lots, each marked", async ({ page }) => {
  await page.goto(`/land?${new URLSearchParams({ state: KL })}`);
  await expect(page.getByRole("status").first()).toContainText(registerStatus({ state: KL }));
  await expect(rows(page)).toHaveCount(KL_SHOWN.length);
  await expect(rows(page).filter({ hasText: ESTIMATE_LABEL })).toHaveCount(KL_ESTIMATED.length);
  // Each marked row is an estimated lot, and no synthetic parcel is marked.
  for (const p of KL_SHOWN) {
    const row = rows(page).filter({ hasText: p.id });
    if (p.estimateOf === null) await expect(row).not.toContainText(ESTIMATE_LABEL);
    else await expect(row).toContainText(ESTIMATE_LABEL);
  }
  await expect(page.getByRole("heading", { level: 1, name: "Land register" })).toBeVisible();
  await expect(page.locator("main")).toContainText(`${PARCEL_COUNT - ESTIMATED_COUNT} synthetic parcels and ${ESTIMATED_COUNT} estimated lots`);

  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("an estimated lot's panel and assessment page show the label and say what it is", async ({ page }) => {
  const lot = KL_ESTIMATED[0]!;
  await page.goto(`/land?${new URLSearchParams({ state: KL, parcel: lot.id })}`);
  const panel = page.getByRole("complementary", { name: lot.id });
  await expect(panel).toContainText(ESTIMATE_LABEL);
  await expect(panel).toContainText(estimateNote("kl_idle_figure"));
  await expect(panel).toContainText("Not recorded, W.P. Kuala Lumpur");

  await page.goto(`/assessment/${lot.id}`);
  await expect(page.getByRole("heading", { level: 1, name: `Decision matrix · ${lot.id}` })).toBeVisible();
  await expect(page.getByText(ESTIMATE_LABEL, { exact: true })).toBeVisible();
  const note = page.getByTestId("estimate-note");
  await expect(note).toHaveText(estimateNote("kl_idle_figure"));
  expect(withoutDisclaimer(await note.innerText())).not.toMatch(/official/i);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a PTP lot names its own figure", async ({ page }) => {
  const lot = REGISTER.find((p) => p.estimateOf === "ptp_idle_figure")!;
  await page.goto(`/assessment/${lot.id}`);
  await expect(page.getByTestId("estimate-note")).toHaveText(estimateNote("ptp_idle_figure"));
});

test("the banner names the estimated lots on every page", async ({ page }) => {
  for (const path of ["/", "/land", "/states", "/method"]) {
    await page.goto(path);
    await expect(page.getByRole("note", { name: "Data notice" })).toContainText(BANNER_LEARNING_NOTE);
  }
  expect(withoutDisclaimer(BANNER_LEARNING_NOTE)).not.toMatch(/official/i);
});
