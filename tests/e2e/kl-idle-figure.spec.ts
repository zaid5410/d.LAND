import { expect, test } from "@playwright/test";
import { BANNER_LEARNING_NOTE, BANNER_TEXT } from "@/components/layout/synthetic-banner";
import { KL_IDLE_FIGURE, figureRows, figureTotals } from "@/lib/config/kl-idle-figure";
import { formatHectares, formatPercent } from "@/lib/format";
import { hydrated } from "./support/hydration";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// The idle-land figure for Kuala Lumpur, for learning only (ticket 33, D24;
// ARCHITECTURE.md §10.2). Runs at 1280 px and 360 px, signed in as the test
// user. Expected figures come from lib/config/kl-idle-figure.ts.

const TOTALS = figureTotals(KL_IDLE_FIGURE);
const ROWS = figureRows(KL_IDLE_FIGURE);
const TITLE = KL_IDLE_FIGURE.source.title;

test("By state shows the Kuala Lumpur figure by ministry, for learning only, apart from the synthetic table", async ({ page }) => {
  await page.goto("/states");
  const card = page.getByTestId("kl-figure");
  await expect(card.getByRole("heading", { level: 2, name: "Idle federal land in W.P. Kuala Lumpur" })).toBeVisible();
  await expect(card.getByText("For learning only", { exact: true })).toBeVisible();
  await expect(page.getByTestId("kl-figure-totals")).toHaveText(
    `${TOTALS.lots} lots · ${formatHectares(TOTALS.ha, 2)}, held by ${ROWS.length} ministries and departments.`,
  );

  const table = card.getByRole("table", { name: /^Idle federal lots in W\.P\. Kuala Lumpur by ministry/ });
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
  await expect(page.getByTestId("kl-figure-source")).toContainText(TITLE);
  await expect(page.getByTestId("kl-figure-source")).toContainText("The list is undated; its latest title registration is 21 Jan 2025.");
  await expect(card).toContainText("For learning purposes only, not for official use.");
  // Ticket 36: its lots are listed in the register as estimated lots and counted in the totals.
  await expect(card).toContainText("Its lots are also listed in the land register as estimated lots");
  await expect(card).toContainText("This table does not change with the page's filters.");
  expect((await card.innerText()).replace(/not for official use/g, "")).not.toMatch(/official/i);

  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the ministry filter changes the synthetic figures but never the Kuala Lumpur one", async ({ page }) => {
  await page.goto("/states");
  await hydrated(page.getByLabel("Ministry"));
  const figure = page.getByTestId("kl-figure");
  const before = await figure.innerText();

  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/ministry=KPM/);
  await expect(page.getByRole("status")).toContainText("summarising");
  expect(await figure.innerText()).toBe(before);

  await page.goto("/states?ministry=NONE&hide=empty");
  await expect(page.getByTestId("kl-figure-totals")).toContainText(`${TOTALS.lots} lots · ${formatHectares(TOTALS.ha, 2)}`);
});

test("the Overview summarises the Kuala Lumpur figure and links to it", async ({ page }) => {
  await page.goto("/");
  const summary = page.getByTestId("kl-figure-summary");
  await expect(summary.getByRole("heading", { level: 2 })).toHaveText(
    `${TOTALS.lots} idle federal lots · ${formatHectares(TOTALS.ha, 2)} in W.P. Kuala Lumpur`,
  );
  await expect(summary).toContainText("For learning purposes only, not for official use");
  await summary.getByRole("link", { name: "See the figure by ministry" }).click();
  await expect(page).toHaveURL(/\/states#kl-idle$/);
  await expect(page.getByTestId("kl-figure")).toBeInViewport();
});

test("the Method page names the source of the Kuala Lumpur figure", async ({ page }) => {
  await page.goto("/method");
  await expect(page.getByText(/One figure for learning only/)).toContainText(TITLE);
});

for (const path of ["/", "/states", "/land", "/method"]) {
  test(`the banner says the Kuala Lumpur figure is for learning only on ${path}`, async ({ page }) => {
    await page.goto(path);
    const banner = page.getByRole("note", { name: "Data notice" });
    await expect(banner).toContainText(BANNER_TEXT);
    await expect(banner).toContainText(BANNER_LEARNING_NOTE);
  });
}
