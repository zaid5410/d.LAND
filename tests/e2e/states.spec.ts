import { expect, test, type Locator, type Page } from "@playwright/test";
import { STATE_NAMES } from "@/lib/config/geography";
import { applyFilters, EMPTY_FILTERS } from "@/lib/filters";
import { formatHectares, formatHectaresNumber } from "@/lib/format";
import { summariseIdleByState, unknownNote, type IdleByStateSummary } from "@/lib/states";
import { countMatching, PARCEL_COUNT, PARCELS, registerStatus } from "./fixture";
import { isNarrow, mainNav } from "./support/nav";

// Idle and underutilised land by state (ticket 25; ARCHITECTURE.md §10.2,
// D20). Runs at 1280 px and 360 px, signed in as the test user (not an admin).
// Expected figures come from data/parcels.json through the same pure function
// the page uses; tests/states.test.ts pins the function itself.

const BANNED = /\b(approved|recommended action|savings|live)\b/i;

function expected(ministry: string | null = null): IdleByStateSummary & { shown: number } {
  const shown = applyFilters(PARCELS, { ...EMPTY_FILTERS, ministry });
  return { ...summariseIdleByState(shown), shown: shown.length };
}

const ALL = expected();

function table(page: Page): Locator {
  return page.getByRole("table");
}

/** The text of each cell in a table row, header cell first. */
async function rowCells(row: Locator): Promise<string[]> {
  return (await row.locator("th, td").allInnerTexts()).map((t) => t.trim());
}

/** What the table row for a state or the total should read. */
function expectedCells(name: string, f: IdleByStateSummary["total"]): string[] {
  return [
    name,
    String(f.idle.parcels),
    formatHectaresNumber(f.idle.ha),
    String(f.underutilised.parcels),
    formatHectaresNumber(f.underutilised.ha),
    String(f.combined.parcels),
    formatHectaresNumber(f.combined.ha),
    String(f.unknownParcels),
  ];
}

async function expectSummary(page: Page, want: IdleByStateSummary) {
  // Tiles: the Malaysia totals, in hectares and parcels.
  for (const key of ["idle", "underutilised", "combined"] as const) {
    const tile = page.getByTestId(`tile-${key}`);
    await expect(tile).toContainText(formatHectares(want.total[key].ha));
    const n = want.total[key].parcels;
    await expect(tile).toContainText(`${n} ${n === 1 ? "parcel" : "parcels"}`);
  }
  await expect(page.getByTestId("unknown-note")).toHaveText(unknownNote(want.total.unknownParcels));

  // Table: exactly 16 rows in the fixed order, then the total row.
  const bodyRows = table(page).locator("tbody tr");
  await expect(bodyRows).toHaveCount(16);
  for (const [i, row] of want.rows.entries()) {
    // innerText of the link includes its screen-reader text, so compare the start of each cell.
    const cells = await rowCells(bodyRows.nth(i));
    const wantCells = expectedCells(row.state, row);
    expect(cells.map((c, j) => (j === 1 || j === 3 ? c.split(/\s/)[0] : c)), row.state).toEqual(wantCells);
  }
  expect(await rowCells(table(page).locator("tfoot tr"))).toEqual(expectedCells("Malaysia", want.total));

  // Chart: the same combined figures as the table, labelled in text.
  const bars = page.getByRole("list", { name: "Combined idle and underutilised hectares by state" }).getByRole("listitem");
  await expect(bars).toHaveCount(16);
  for (const [i, row] of want.rows.entries()) {
    const n = row.combined.parcels;
    await expect(bars.nth(i)).toHaveText(
      `${row.state}${formatHectares(row.combined.ha)} · ${n} ${n === 1 ? "parcel" : "parcels"}`,
    );
  }
}

test("shows every state's idle and underutilised land, with Malaysia totals", async ({ page }) => {
  await page.goto("/states");
  await expect(page.getByRole("heading", { level: 1, name: "Idle and underutilised land by state" })).toBeVisible();
  await expect((await mainNav(page)).getByRole("link", { name: "By state", exact: true })).toHaveAttribute("aria-current", "page");
  if (isNarrow(page)) await page.keyboard.press("Escape");
  await expect(page.getByRole("status")).toHaveText(`Summarising ${PARCEL_COUNT} of ${PARCEL_COUNT} parcels`);

  // The data has unknown parcels, and states with none idle or underutilised.
  expect(ALL.total.unknownParcels).toBeGreaterThan(0);
  expect(ALL.rows.some((r) => r.combined.parcels === 0)).toBe(true);
  expect(ALL.rows.map((r) => r.state)).toEqual(STATE_NAMES);
  await expectSummary(page, ALL);

  // A state with none shows 0 parcels and 0 ha, with no link.
  const labuan = table(page).locator("tbody tr", { has: page.getByRole("rowheader", { name: "W.P. Labuan" }) });
  expect(await rowCells(labuan)).toEqual(["W.P. Labuan", "0", "0.0", "0", "0.0", "0", "0.0", expect.any(String)]);
  await expect(labuan.getByRole("link")).toHaveCount(0);

  // The chart has a text alternative: its description names the table.
  await expect(page.getByText("the table below holds the same figures")).toBeVisible();
});

test("idle and underutilised figures link to the land register for that state", async ({ page }) => {
  const row = ALL.rows.find((r) => r.idle.parcels > 0 && r.underutilised.parcels > 0)!;
  await page.goto("/states");
  await page.getByRole("link", { name: new RegExp(`idle parcels? in ${row.state.replace(/\./g, "\\.")},`) }).click();
  await expect(page).toHaveURL(`/land?${new URLSearchParams({ state: row.state, utilisation: "idle" })}`);
  const count = countMatching({ state: row.state, utilisation: ["idle"] });
  expect(count).toBe(row.idle.parcels);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ state: row.state, utilisation: ["idle"] }));

  await page.goto("/states");
  await page.getByRole("link", { name: new RegExp(`underutilised parcels? in ${row.state.replace(/\./g, "\\.")},`) }).click();
  await expect(page).toHaveURL(`/land?${new URLSearchParams({ state: row.state, utilisation: "underutilised" })}`);
  expect(countMatching({ state: row.state, utilisation: ["underutilised"] })).toBe(row.underutilised.parcels);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ state: row.state, utilisation: ["underutilised"] }));
});

test("the ministry filter narrows every figure, keeps the links in step, and survives a reload", async ({ page }) => {
  const kpm = expected("KPM");
  expect(kpm.shown).toBeGreaterThan(0);
  expect(kpm.shown).toBeLessThan(PARCEL_COUNT);

  await page.goto("/states");
  // Only the ministry filter is offered here.
  await expect(page.getByRole("combobox", { name: "State", exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Observed utilisation", exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveCount(1);
  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/\/states\?ministry=KPM$/);
  await expect(page.getByRole("status")).toHaveText(`Summarising ${kpm.shown} of ${PARCEL_COUNT} parcels`);
  await expectSummary(page, kpm);

  await page.reload();
  await expect(page.getByLabel("Ministry")).toHaveValue("KPM");
  await expectSummary(page, kpm);

  // A register link keeps the ministry, so the register lists the parcels counted.
  const row = kpm.rows.find((r) => r.idle.parcels > 0);
  if (row) {
    const link = page.getByRole("link", { name: new RegExp(`idle parcels? in ${row.state.replace(/\./g, "\\.")},`) });
    await expect(link).toHaveAttribute(
      "href",
      `/land?${new URLSearchParams({ state: row.state, ministry: "KPM", utilisation: "idle" })}`,
    );
  }

  await page.getByRole("link", { name: "Clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/states$/);
  await expectSummary(page, ALL);
});

test("a ministry with no parcels shows the empty state and zero figures", async ({ page }) => {
  await page.goto("/states?ministry=NONE");
  await expect(page.getByText("No parcels match these filters")).toBeVisible();
  await expectSummary(page, expected("NONE"));
  await page.getByRole("link", { name: "clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/states$/);
});

test("other filter parameters in the URL are ignored", async ({ page }) => {
  await page.goto("/states?state=Selangor&utilisation=utilised");
  await expect(page.getByRole("status")).toHaveText(`Summarising ${PARCEL_COUNT} of ${PARCEL_COUNT} parcels`);
  await expectSummary(page, ALL);
});

test("the Overview's next step for the largest states opens the summary by state", async ({ page }) => {
  // The ticket 25 tile became this prompt in the Overview redesign (ticket 29).
  await page.goto("/");
  const phone = (page.viewportSize()?.width ?? 1280) < 640;
  const step = page.getByTestId(phone ? "next-mobile-top_states" : "next-top_states");
  const largest = [...ALL.rows].sort((a, b) => b.combined.ha - a.combined.ha)[0]!;
  await expect(step).toContainText(largest.state);
  await step.getByRole("link").click();
  await expect(page).toHaveURL(/\/states$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Idle and underutilised land by state");
});

test("the main navigation links to the summary by state", async ({ page }) => {
  await page.goto("/land");
  await (await mainNav(page)).getByRole("link", { name: "By state" }).click();
  await expect(page).toHaveURL(/\/states$/);
});

test("the page uses no approval wording", async ({ page }) => {
  await page.goto("/states");
  await expect(page.getByRole("table")).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});

test("a stale session cookie is refused by the page itself, not only the proxy", async ({ browser }) => {
  const context = await browser.newContext({
    storageState: {
      cookies: [
        {
          name: "dland_session",
          value: "stale-token-that-matches-no-session",
          domain: "localhost",
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: false,
          sameSite: "Lax",
        },
      ],
      origins: [],
    },
  });
  const page = await context.newPage();
  await page.goto("/states");
  await expect(page).toHaveURL(/\/login\?next=%2Fstates$/);
  await context.close();
});
