import { expect, test } from "@playwright/test";
import { BANNER_OFFICIAL_NOTE, BANNER_TEXT } from "@/components/layout/synthetic-banner";
import { OFFICIAL_KL_IDLE, officialFigureRows, officialFigureTotals } from "@/lib/config/official-figures";
import { formatHectares, formatPercent } from "@/lib/format";
import { hydrated } from "./support/hydration";

// The official idle-land figure for Kuala Lumpur (ticket 33, D24;
// ARCHITECTURE.md §10.2). Runs at 1280 px and 360 px, signed in as the test
// user. Expected figures come from lib/config/official-figures.ts.

const BANNED = /\b(approved|recommended action|savings|live)\b/i;
const TOTALS = officialFigureTotals(OFFICIAL_KL_IDLE);
const ROWS = officialFigureRows(OFFICIAL_KL_IDLE);
const TITLE = OFFICIAL_KL_IDLE.source.title;

test("By state shows the official figure by ministry, apart from the synthetic table", async ({ page }) => {
  await page.goto("/states");
  const card = page.getByTestId("official-figure");
  await expect(card.getByRole("heading", { level: 2, name: "Idle federal land in W.P. Kuala Lumpur" })).toBeVisible();
  await expect(card.getByText("Official figure", { exact: true })).toBeVisible();
  await expect(page.getByTestId("official-totals")).toHaveText(
    `${TOTALS.lots} lots · ${formatHectares(TOTALS.ha, 2)}, held by ${ROWS.length} ministries and departments.`,
  );

  const table = card.getByRole("table", { name: /Official figure: idle federal lots in W\.P\. Kuala Lumpur/ });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(ROWS.length);
  for (const [i, row] of ROWS.entries()) {
    await expect(rows.nth(i).getByRole("rowheader")).toHaveText(`${row.nameEn} (${row.ministry})`);
    await expect(rows.nth(i).getByRole("cell")).toHaveText([
      String(row.lots),
      formatHectares(row.ha, 2),
      formatPercent(row.sharePct, 1),
    ]);
  }
  await expect(table.locator("tfoot tr").getByRole("cell")).toHaveText([
    String(TOTALS.lots),
    formatHectares(TOTALS.ha, 2),
    "100.0%",
  ]);
  await expect(page.getByTestId("official-source")).toContainText(TITLE);
  await expect(page.getByTestId("official-source")).toContainText("The list is undated; its latest title registration is 21 Jan 2025.");
  await expect(card).toContainText("not added to the synthetic figures above and does not change with their filters");

  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the ministry filter changes the synthetic figures but never the official one", async ({ page }) => {
  await page.goto("/states");
  await hydrated(page.getByLabel("Ministry"));
  const official = page.getByTestId("official-figure");
  const before = await official.innerText();

  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/ministry=KPM/);
  await expect(page.getByRole("status")).toContainText("summarising");
  expect(await official.innerText()).toBe(before);

  await page.goto("/states?ministry=NONE&hide=empty");
  await expect(page.getByTestId("official-totals")).toContainText(`${TOTALS.lots} lots · ${formatHectares(TOTALS.ha, 2)}`);
});

test("the Overview summarises the official figure and links to it", async ({ page }) => {
  await page.goto("/");
  const summary = page.getByTestId("official-summary");
  await expect(summary.getByRole("heading", { level: 2 })).toHaveText(
    `${TOTALS.lots} idle federal lots · ${formatHectares(TOTALS.ha, 2)} in W.P. Kuala Lumpur`,
  );
  await expect(summary).toContainText("Not added to the synthetic figures");
  await summary.getByRole("link", { name: "See the figure by ministry" }).click();
  await expect(page).toHaveURL(/\/states#official-kl$/);
  await expect(page.getByTestId("official-figure")).toBeInViewport();
});

test("the Method page names the source of the official figure", async ({ page }) => {
  await page.goto("/method");
  await expect(page.getByText(/One official figure, marked “Official”/)).toContainText(TITLE);
});

for (const path of ["/", "/states", "/land", "/method"]) {
  test(`the banner names the official figure on ${path}`, async ({ page }) => {
    await page.goto(path);
    const banner = page.getByRole("note", { name: "Data notice" });
    await expect(banner).toContainText(BANNER_TEXT);
    await expect(banner).toContainText(BANNER_OFFICIAL_NOTE);
  });
}
