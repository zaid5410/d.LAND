import { expect, test, type Locator, type Page } from "@playwright/test";
import { applyFilters, EMPTY_FILTERS } from "@/lib/filters";
import { formatHectares } from "@/lib/format";
import {
  DEFAULT_STATE_VIEW,
  stateBarScale,
  stateRowsShown,
  summariseStateTable,
  type LandFigure,
  type StateTable,
  type StateView,
} from "@/lib/states";
import { countMatching, PARCEL_COUNT, PARCELS, registerStatus } from "./fixture";
import { hydrated } from "./support/hydration";
import { isNarrow, mainNav } from "./support/nav";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Idle and underutilised land by state (tickets 25 and 31; artboard 5;
// ARCHITECTURE.md §10.2, D20). Runs at 1280 px and 360 px, signed in as the
// test user (not an admin). Expected figures come from data/parcels.json
// through the same pure functions the page uses; tests/states.test.ts and
// tests/states-table.test.ts pin the functions themselves.


function expected(ministry: string | null = null): StateTable & { shown: number } {
  const shown = applyFilters(PARCELS, { ...EMPTY_FILTERS, ministry });
  return { ...summariseStateTable(shown), shown: shown.length };
}

const ALL = expected();
const view = (over: Partial<StateView> = {}): StateView => ({ ...DEFAULT_STATE_VIEW, ...over });
const pair = (f: LandFigure) => `${f.parcels} · ${formatHectares(f.ha)}`;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The synthetic table by state; the Kuala Lumpur idle-land figure (ticket 33) has its own table below it. */
function table(page: Page): Locator {
  return page.getByRole("region", { name: /^Idle and underutilised land by state/ }).getByRole("table");
}

/** Each cell's visible text, header cell first. Links hide their visible text from screen readers and add their own, so only the first line is read. */
async function rowCells(row: Locator): Promise<string[]> {
  return row.locator("th, td").evaluateAll((cells) =>
    cells.map((cell) =>
      Array.from(cell.querySelectorAll<HTMLElement>(".sr-only")).reduce(
        (text, hidden) => text.replace(hidden.innerText, ""),
        (cell as HTMLElement).innerText,
      ).replace(/\s+/g, " ").trim(),
    ),
  );
}

/** What a state's row or the Malaysia row should read. */
function expectedCells(name: string, f: StateTable["total"], combined: string): string[] {
  const all = `${pair(f.all)}${f.unknownParcels > 0 ? ` ${f.unknownParcels} not recorded` : ""}`;
  return [name, pair(f.idle), pair(f.underutilised), combined, all];
}

/** Checks the tiles, the listed rows in order and the total row, for the ministry's figures and this view. */
async function expectTable(page: Page, want: StateTable & { shown: number }, v: StateView = DEFAULT_STATE_VIEW) {
  await expect(page.getByTestId("tile-idle")).toContainText(formatHectares(want.total.idle.ha));
  await expect(page.getByTestId("tile-underutilised")).toContainText(formatHectares(want.total.underutilised.ha));
  const unknown = want.total.unknownParcels;
  await expect(page.getByTestId("tile-unknown")).toContainText(`${unknown} ${unknown === 1 ? "parcel" : "parcels"}`);

  const listed = stateRowsShown(want.rows, v);
  await expect(page.getByRole("status")).toHaveText(
    `Showing ${listed.length} of 16 states and territories · summarising ${want.shown} of ${PARCEL_COUNT} parcels`,
  );
  const bodyRows = table(page).locator("tbody tr");
  if (listed.length === 0) {
    await expect(bodyRows).toHaveCount(1);
    await expect(page.getByTestId("empty-states")).toContainText("No states match these filters");
  } else {
    await expect(bodyRows).toHaveCount(listed.length);
    for (const [i, row] of listed.entries()) {
      expect(await rowCells(bodyRows.nth(i)), row.state).toEqual(
        expectedCells(row.state, row, formatHectares(row.combined.ha)),
      );
    }
  }
  // The Malaysia total is last, whatever the sort, search or switch, and always covers every state.
  expect(await rowCells(table(page).locator("tfoot tr"))).toEqual(
    expectedCells("Malaysia", want.total, formatHectares(want.total.combined.ha)),
  );
}

test("lists every state, largest idle and underutilised area first, with the Malaysia total last", async ({ page }) => {
  await page.goto("/states");
  await expect(page.getByRole("heading", { level: 1, name: "Idle and underutilised land by state" })).toBeVisible();
  await expect((await mainNav(page)).getByRole("link", { name: "By state", exact: true })).toHaveAttribute("aria-current", "page");
  if (isNarrow(page)) await page.keyboard.press("Escape");

  // The data has unknown parcels. (Since ticket 36 an estimated idle lot puts
  // every state in the table; the unit tests cover a state with none.)
  expect(ALL.total.unknownParcels).toBeGreaterThan(0);
  expect(ALL.total.all.parcels).toBe(PARCEL_COUNT);
  await expectTable(page, ALL);

  const header = page.getByRole("columnheader", { name: /Idle \+ underutilised/ });
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(table(page).locator("caption")).toContainText("16 states and territories, sorted by idle + underutilised, largest first");

  // Every listed state has a bar on the shared scale, named in text below the table.
  await expect(table(page).locator("tbody").getByTestId("bar")).toHaveCount(16);
  const scale = stateBarScale(ALL.rows);
  await expect(page.getByTestId("scale-note")).toContainText(
    `Bars share one scale (largest: ${scale.state}, ${formatHectares(scale.ha)}).`,
  );
  const largest = table(page).locator("tbody tr").first().getByTestId("bar");
  const width = (await largest.locator("span").evaluateAll((spans) => spans.reduce((w, s) => w + s.getBoundingClientRect().width, 0)));
  const track = (await largest.boundingBox())!.width;
  expect(width / track).toBeGreaterThan(0.97);

  // W.P. Labuan's only idle parcel is an estimated lot (ticket 36): it is
  // counted and linked like any parcel; with no underutilised parcel, that
  // figure stays zero with no link. (A ministry with no parcels, below, covers
  // a row of zeros.)
  const labuan = table(page).locator("tbody tr", { has: page.getByRole("rowheader", { name: "W.P. Labuan" }) });
  await expect(labuan.getByRole("link")).toHaveCount(1);
  expect((await rowCells(labuan))[2]).toBe("0 · 0.0 ha");
});

test("each column sorts both ways, in the URL, and the total row stays last", async ({ page }) => {
  await page.goto("/states");
  await page.getByRole("link", { name: /^State or territory/ }).click();
  await expect(page).toHaveURL(/\/states\?sort=state&dir=asc$/);
  await expect(page.getByRole("columnheader", { name: /State or territory/ })).toHaveAttribute("aria-sort", "ascending");
  await expectTable(page, ALL, view({ sort: { key: "state", dir: "asc" } }));

  await page.getByRole("link", { name: /^State or territory/ }).click();
  await expect(page).toHaveURL(/\/states\?sort=state&dir=desc$/);
  await expectTable(page, ALL, view({ sort: { key: "state", dir: "desc" } }));

  await page.getByRole("link", { name: /^All parcels/ }).click();
  await expect(page).toHaveURL(/\/states\?sort=all&dir=desc$/);
  await expectTable(page, ALL, view({ sort: { key: "all", dir: "desc" } }));

  await page.reload();
  await expect(page.getByRole("columnheader", { name: /All parcels/ })).toHaveAttribute("aria-sort", "descending");
  await expectTable(page, ALL, view({ sort: { key: "all", dir: "desc" } }));
});

test("the state search and 'Hide states with none' narrow the list but never the totals", async ({ page }) => {
  await page.goto("/states?sort=state&dir=asc");
  await page.getByLabel("Find a state").fill("sa");
  await expect(page).toHaveURL(/\/states\?q=sa&sort=state&dir=asc$/);
  await expectTable(page, ALL, view({ q: "sa", sort: { key: "state", dir: "asc" } }));

  await page.getByLabel("Find a state").fill("");
  await page.getByLabel("Hide states with none").check();
  await expect(page).toHaveURL(/\/states\?hide=empty&sort=state&dir=asc$/);
  const hidden = view({ hideEmpty: true, sort: { key: "state", dir: "asc" } });
  expect(stateRowsShown(ALL.rows, hidden)).toHaveLength(ALL.rows.filter((r) => r.combined.parcels > 0).length);
  await expectTable(page, ALL, hidden);

  await page.reload();
  await expect(page.getByLabel("Hide states with none")).toBeChecked();
  await expectTable(page, ALL, hidden);

  // A search that finds nothing says so; clearing keeps the sort.
  await page.getByLabel("Find a state").fill("nowhere");
  await expectTable(page, ALL, view({ q: "nowhere", hideEmpty: true, sort: { key: "state", dir: "asc" } }));
  await page.getByTestId("empty-states").getByRole("link", { name: "clear filters" }).click();
  await expect(page).toHaveURL(/\/states\?sort=state&dir=asc$/);
  await expect(page.getByLabel("Find a state")).toHaveValue("");
  await expect(page.getByLabel("Hide states with none")).not.toBeChecked();
});

test("typing a search of several words quickly keeps every character", async ({ page }) => {
  // The URL lags behind the box and holds the search trimmed; the box must
  // not snap back to an earlier value ("w.p.") as the URL catches up.
  await page.goto("/states");
  const box = page.getByLabel("Find a state");
  await hydrated(box);
  // About 20 keys a second: fast enough that the URL lands after the next key.
  await box.pressSequentially("w.p. kuala", { delay: 50 });
  await expect(page).toHaveURL(/\/states\?q=w\.p\.\+kuala$/);
  await expect(box).toHaveValue("w.p. kuala");
  await expectTable(page, ALL, view({ q: "w.p. kuala" }));
});

test("below 640 px the table scrolls inside its own region, with the state column fixed", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) >= 640, "phone only");
  await page.goto("/states");
  // The summary line sits above the scrolling region, so it is never cut off.
  const summary = page.getByTestId("table-summary");
  await summary.scrollIntoViewIfNeeded();
  await expect(summary).toBeInViewport({ ratio: 1 });
  const region = page.getByRole("region", { name: /Idle and underutilised land by state, scrolls sideways/ });
  expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await table(page).locator("tbody tr").first().scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const first = table(page).locator("tbody tr").first().getByRole("rowheader");
  const before = (await first.boundingBox())!.x;
  await region.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect.poll(async () => (await first.boundingBox())!.x).toBe(before);
  await expect(first).toBeInViewport();
  await expect(table(page).locator("tbody tr").first().locator("td").last()).toBeInViewport();
});

test("idle and underutilised figures link to the land register for that state", async ({ page }) => {
  const row = ALL.rows.find((r) => r.idle.parcels > 0 && r.underutilised.parcels > 0)!;
  await page.goto("/states");
  await page.getByRole("link", { name: new RegExp(`idle parcels? in ${escape(row.state)},`) }).click();
  await expect(page).toHaveURL(`/land?${new URLSearchParams({ state: row.state, utilisation: "idle" })}`);
  expect(countMatching({ state: row.state, utilisation: ["idle"] })).toBe(row.idle.parcels);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ state: row.state, utilisation: ["idle"] }));

  await page.goto("/states");
  await page.getByRole("link", { name: new RegExp(`underutilised parcels? in ${escape(row.state)},`) }).click();
  await expect(page).toHaveURL(`/land?${new URLSearchParams({ state: row.state, utilisation: "underutilised" })}`);
  expect(countMatching({ state: row.state, utilisation: ["underutilised"] })).toBe(row.underutilised.parcels);
  await expect(page.getByRole("status")).toHaveText(registerStatus({ state: row.state, utilisation: ["underutilised"] }));
});

test("the ministry filter narrows every figure, keeps the links in step, and survives a reload", async ({ page }) => {
  const kpm = expected("KPM");
  expect(kpm.shown).toBeGreaterThan(0);
  expect(kpm.shown).toBeLessThan(PARCEL_COUNT);

  await page.goto("/states");
  // Only the ministry drop-down is offered here.
  await expect(page.getByRole("combobox")).toHaveCount(1);
  await page.getByLabel("Ministry").selectOption("KPM");
  await expect(page).toHaveURL(/\/states\?ministry=KPM$/);
  await expectTable(page, kpm);

  await page.reload();
  await expect(page.getByLabel("Ministry")).toHaveValue("KPM");
  await expectTable(page, kpm);

  // A register link keeps the ministry, so the register lists the parcels counted.
  const row = kpm.rows.find((r) => r.idle.parcels > 0);
  if (row) {
    const link = page.getByRole("link", { name: new RegExp(`idle parcels? in ${escape(row.state)},`) });
    await expect(link).toHaveAttribute("href", `/land?${new URLSearchParams({ state: row.state, ministry: "KPM", utilisation: "idle" })}`);
  }
  // So does the map link.
  await expect(page.getByRole("link", { name: "See them on the map" })).toHaveAttribute("href", "/?ministry=KPM");
});

test("a ministry with no parcels shows the empty state and zero figures", async ({ page }) => {
  await page.goto("/states?ministry=NONE");
  await expect(page.getByTestId("empty-parcels")).toContainText("No parcels match these filters");
  await expectTable(page, expected("NONE"));
  await expect(page.getByTestId("scale-note")).toContainText("No state has idle or underutilised land for these filters.");
  await page.getByTestId("empty-parcels").getByRole("link", { name: "clear filters", exact: true }).click();
  await expect(page).toHaveURL(/\/states$/);
});

test("other filter parameters in the URL are ignored", async ({ page }) => {
  await page.goto("/states?state=Selangor&utilisation=utilised&unit=parcels");
  await expectTable(page, ALL);
});

test("the key names both bar colours in words", async ({ page }) => {
  await page.goto("/states");
  const key = page.getByTestId("scale-note").locator("..");
  await expect(key.getByText("Idle", { exact: true })).toBeVisible();
  await expect(key.getByText("Underutilised", { exact: true })).toBeVisible();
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
  await expect(table(page)).toBeVisible();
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
