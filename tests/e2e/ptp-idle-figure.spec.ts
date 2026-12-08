import { expect, test } from "@playwright/test";
import { BANNER_LEARNING_NOTE } from "@/components/layout/synthetic-banner";
import { KL_IDLE_FIGURE, figureTotals } from "@/lib/config/kl-idle-figure";
import { PTP_IDLE_FIGURE, ptpFigureRows, ptpFigureTotals } from "@/lib/config/ptp-idle-figure";
import { formatHectares, formatPercent } from "@/lib/format";
import { hydrated } from "./support/hydration";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// The idle-land figure for Pesuruhjaya Tanah Persekutuan (PTP), by state, for
// learning only (ticket 34, D24; ARCHITECTURE.md §10.2). Runs at 1280 px and
// 360 px, signed in as the test user. Expected figures come from
// lib/config/ptp-idle-figure.ts.

const TOTALS = ptpFigureTotals(PTP_IDLE_FIGURE);
const ROWS = ptpFigureRows(PTP_IDLE_FIGURE);
const KL = figureTotals(KL_IDLE_FIGURE);
const TITLE = PTP_IDLE_FIGURE.source.title;

test("By state shows the PTP figure by state, for learning only, after the Kuala Lumpur figure", async ({ page }) => {
  await page.goto("/states");
  const card = page.getByTestId("ptp-figure");
  await expect(
    card.getByRole("heading", { level: 2, name: "Idle federal land held by Pesuruhjaya Tanah Persekutuan (PTP)" }),
  ).toBeVisible();
  await expect(card.getByText("For learning only", { exact: true })).toBeVisible();
  await expect(page.getByTestId("ptp-figure-totals")).toHaveText(
    `${TOTALS.lots} lots · ${formatHectares(TOTALS.ha, 2)}, in ${ROWS.length} states and federal territories.`,
  );

  const table = card.getByRole("table", { name: /^Idle federal lots held by Pesuruhjaya Tanah Persekutuan \(PTP\) by state/ });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(ROWS.length);
  for (const [i, row] of ROWS.entries()) {
    await expect(rows.nth(i).getByRole("rowheader")).toHaveText(row.state);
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
  await expect(page.getByTestId("ptp-figure-source")).toContainText(TITLE);
  await expect(page.getByTestId("ptp-figure-source")).toContainText("status as at 24 Apr 2026");
  await expect(page.getByTestId("ptp-figure-rule")).toContainText("Of the 60 lots listed, the 2 rented lots are left out.");
  await expect(card).toContainText("For learning purposes only, not for official use.");
  // Ticket 36: its lots are listed as estimated lots; its Kuala Lumpur lots are different lots from the other figure's.
  await expect(card).toContainText("Its lots are also listed in the land register as estimated lots");
  await expect(card).toContainText("Its lots in W.P. Kuala Lumpur are different lots from the Kuala Lumpur figure's, so both are listed.");
  expect((await card.innerText()).replace(/not for official use/g, "")).not.toMatch(/official/i);

  // The Kuala Lumpur figure comes first, and keeps its own totals.
  const klBox = await page.getByTestId("kl-figure").boundingBox();
  const ptpBox = await card.boundingBox();
  expect(klBox!.y).toBeLessThan(ptpBox!.y);
  await expect(page.getByTestId("kl-figure-totals")).toContainText(`${KL.lots} lots · ${formatHectares(KL.ha, 2)}`);

  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the ministry filter changes the synthetic figures but never the PTP one", async ({ page }) => {
  await page.goto("/states");
  await hydrated(page.getByLabel("Ministry"));
  const figure = page.getByTestId("ptp-figure");
  const before = await figure.innerText();

  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/ministry=KPM/);
  await expect(page.getByRole("status")).toContainText("summarising");
  expect(await figure.innerText()).toBe(before);

  await page.goto("/states?ministry=NONE&hide=empty");
  await expect(page.getByTestId("ptp-figure-totals")).toContainText(`${TOTALS.lots} lots · ${formatHectares(TOTALS.ha, 2)}`);
});

test("the Overview summarises the PTP figure and links to it", async ({ page }) => {
  await page.goto("/");
  const summary = page.getByTestId("ptp-figure-summary");
  await expect(summary.getByRole("heading", { level: 2 })).toHaveText(
    `${TOTALS.lots} idle federal lots · ${formatHectares(TOTALS.ha, 2)} held by PTP in ${ROWS.length} states and federal territories`,
  );
  await expect(summary).toContainText("For learning purposes only, not for official use");
  expect((await summary.innerText()).replace(/not for official use/g, "")).not.toMatch(/official/i);
  await summary.getByRole("link", { name: "See the PTP figure by state" }).click();
  await expect(page).toHaveURL(/\/states#ptp-idle$/);
  await expect(page.getByTestId("ptp-figure")).toBeInViewport();
});

test("the Method page names the source of the PTP figure", async ({ page }) => {
  await page.goto("/method");
  await expect(page.getByText(/A second figure for learning only/)).toContainText(TITLE);
});

test("the banner says the PTP figure is for learning only", async ({ page }) => {
  await page.goto("/states");
  await expect(page.getByRole("note", { name: "Data notice" })).toContainText(BANNER_LEARNING_NOTE);
});
