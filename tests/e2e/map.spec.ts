import { expect, test, type Locator, type Page } from "@playwright/test";
import { STATE_NAMES, type StateName } from "@/lib/config/geography";
import { applyFilters, EMPTY_FILTERS, type ParcelFilters } from "@/lib/filters";
import { formatHectares } from "@/lib/format";
import { buildStateMapRows, stateAccessibleName, type StateMapRow } from "@/lib/map";
import { buildOverviewParcels } from "@/lib/overview";
import { PARCELS } from "./fixture";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// The interactive state map on the Overview (ticket 28; ARCHITECTURE.md §10.5,
// D21). Runs at 1280 px and 360 px. Expected figures come from
// data/parcels.json through the same pure functions the map uses;
// tests/map.test.ts pins those functions against summariseIdleByState.

const OVERVIEW = buildOverviewParcels(PARCELS);

function expectedRows(filters: Partial<ParcelFilters> = {}): StateMapRow[] {
  return buildStateMapRows(applyFilters(OVERVIEW, { ...EMPTY_FILTERS, ...filters }));
}

const ROWS = expectedRows();
const row = (state: StateName, rows = ROWS) => rows.find((r) => r.state === state)!;

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640;

function mapSvg(page: Page): Locator {
  return page.locator('svg[aria-label^="Map of Malaysia"]');
}

/** A state or territory's button: the state's outline, or a territory's callout bubble. */
function stateButton(page: Page, state: StateName): Locator {
  return mapSvg(page).getByRole("button", { name: stateAccessibleName(row(state)), exact: true });
}

/** A point on screen where this element is the one a click or tap reaches (not a marker or another state). */
async function spotOn(target: Locator): Promise<{ x: number; y: number }> {
  await target.scrollIntoViewIfNeeded();
  const spot = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (let fy = 0.5; fy < 1; fy += 0.05) {
      for (const sy of [fy, 1 - fy]) {
        for (let fx = 0.5; fx < 1; fx += 0.05) {
          for (const sx of [fx, 1 - fx]) {
            const x = r.left + r.width * sx;
            const y = r.top + r.height * sy;
            if (document.elementFromPoint(x, y) === el) return { x, y };
          }
        }
      }
    }
    return null;
  });
  if (!spot) throw new Error("No clickable spot on the element");
  return spot;
}

function panel(page: Page): Locator {
  return page.getByRole("complementary", { name: "Selected state" });
}

async function viewBox(page: Page): Promise<number[]> {
  return (await mapSvg(page).getAttribute("viewBox"))!.split(" ").map(Number);
}

/** Waits until React has hydrated the map, so a click or key press is handled. */
async function hydrated(page: Page) {
  await expect
    .poll(() => mapSvg(page).evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))))
    .toBe(true);
}

/** Records every request to another origin and every CSP violation. */
async function watchOutside(page: Page): Promise<{ external: string[]; violations: string[] }> {
  const external: string[] = [];
  const violations: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["http:", "https:"].includes(url.protocol)) return;
    if (url.host !== new URL(page.url() || "http://localhost:3100").host) external.push(request.url());
  });
  page.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  return { external, violations };
}

async function expectPanelFor(page: Page, state: StateName, rows = ROWS) {
  const r = row(state, rows);
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText(state);
  await expect(panel(page)).toContainText(`Idle${formatHectares(r.idle.ha)}${r.idle.parcels} ${r.idle.parcels === 1 ? "parcel" : "parcels"}`);
  await expect(panel(page)).toContainText(
    `Underutilised${formatHectares(r.underutilised.ha)}${r.underutilised.parcels} ${r.underutilised.parcels === 1 ? "parcel" : "parcels"}`,
  );
  await expect(panel(page)).toContainText(`All federal parcels here: ${r.all.parcels} ${r.all.parcels === 1 ? "parcel" : "parcels"} · ${formatHectares(r.all.ha)}.`);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await hydrated(page);
});

test("draws all 16 states and territories, each reachable and selectable with the keyboard", async ({ page }) => {
  const seen = await watchOutside(page);
  for (const state of STATE_NAMES) await expect(stateButton(page, state)).toHaveCount(1);
  await expect(mapSvg(page).locator("path[data-state]")).toHaveCount(16);
  await expect(page.getByText("Illustrative map, not an authoritative boundary or cadastral map.", { exact: false })).toBeVisible();
  await expect(page.getByText("Natural Earth", { exact: false })).toBeVisible();

  // Tab from the first state through every state and territory.
  await stateButton(page, "Johor").focus();
  const reached = new Set<string>();
  for (let i = 0; i < 16; i++) {
    const name = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
    reached.add(name.split(":")[0]!);
    await page.keyboard.press("Tab");
  }
  expect([...reached].sort()).toEqual([...STATE_NAMES].sort());

  // Enter selects; the URL does not change.
  const url = page.url();
  await stateButton(page, "Kelantan").focus();
  await page.keyboard.press("Enter");
  await expect(stateButton(page, "Kelantan")).toHaveAttribute("aria-pressed", "true");
  await expectPanelFor(page, "Kelantan");
  await expect(mapSvg(page).getByTestId("selection-outline")).toHaveCount(1);
  expect(page.url()).toBe(url);

  // Space on a territory's callout selects the territory.
  await stateButton(page, "W.P. Putrajaya").focus();
  await page.keyboard.press(" ");
  await expectPanelFor(page, "W.P. Putrajaya");

  expect(seen.external).toEqual([]);
  expect(seen.violations).toEqual([]);
});

test("a click selects a state, a second click clears it, and the panel links to the register", async ({ page }) => {
  // Perak is drawn in both the whole-map and the Peninsular view.
  const perak = await spotOn(stateButton(page, "Perak"));
  await page.mouse.click(perak.x, perak.y);
  await expect(stateButton(page, "Perak")).toHaveAttribute("aria-pressed", "true");
  await expectPanelFor(page, "Perak");
  const list = panel(page).getByRole("list", { name: "Parcels in Perak" });
  await expect(list.getByRole("listitem")).toHaveCount(row("Perak").all.parcels);

  await page.mouse.click(perak.x, perak.y);
  await expect(stateButton(page, "Perak")).toHaveAttribute("aria-pressed", "false");
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("All parcels shown");

  // A territory's callout is clickable like a state.
  await page.locator('[data-callout="W.P. Kuala Lumpur"] circle').last().click();
  await expectPanelFor(page, "W.P. Kuala Lumpur");
  await panel(page).getByRole("link", { name: "Open W.P. Kuala Lumpur in the land register" }).click();
  await expect(page).toHaveURL(/\/land\?state=W\.P\.\+Kuala\+Lumpur$/);
});

test("hovering a state shows a tooltip but never selects it", async ({ page }) => {
  test.skip(isPhone(page), "A phone has no hover; a tap selects.");
  const tooltip = page.getByTestId("map-tooltip");
  const perak = await spotOn(stateButton(page, "Perak"));
  await page.mouse.move(perak.x, perak.y);
  await expect(tooltip).toContainText("Perak");
  await expect(tooltip).toContainText(`Idle ${row("Perak").idle.parcels} · ${formatHectares(row("Perak").idle.ha)}`);
  await expect(stateButton(page, "Perak")).toHaveAttribute("aria-pressed", "false");
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("All parcels shown");

  // With a state selected, hovering another keeps the selection.
  await stateButton(page, "Kelantan").focus();
  await page.keyboard.press("Enter");
  await expectPanelFor(page, "Kelantan");
  await page.mouse.move(1, 1);
  await page.mouse.move(perak.x, perak.y);
  await expect(tooltip).toContainText("Perak");
  await expect(stateButton(page, "Perak")).toHaveAttribute("aria-pressed", "false");
  await expect(stateButton(page, "Kelantan")).toHaveAttribute("aria-pressed", "true");
  await expectPanelFor(page, "Kelantan");
});

test("starts on the right view, and the zoom, pan, region and drag controls move it", async ({ page }) => {
  const regions = page.getByRole("group", { name: "Show a region" });
  const start = await viewBox(page);
  if (isPhone(page)) {
    await expect(regions.getByRole("button", { name: "Peninsular" })).toHaveAttribute("aria-pressed", "true");
    expect(start[2]).toBeLessThan(400);
  } else {
    await expect(regions.getByRole("button", { name: "All of Malaysia" })).toHaveAttribute("aria-pressed", "true");
    expect(start[0]).toBe(0);
  }

  await page.getByRole("button", { name: "Zoom in" }).click();
  const zoomed = await viewBox(page);
  expect(zoomed[2]).toBeLessThan(start[2]!);
  await expect(regions.getByRole("button", { pressed: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Pan right" }).click();
  const panned = await viewBox(page);
  expect(panned[0]).toBeGreaterThan(zoomed[0]!);
  await page.getByRole("button", { name: "Zoom out" }).click();
  expect((await viewBox(page))[2]).toBeGreaterThan(panned[2]!);

  await regions.getByRole("button", { name: "Sabah and Sarawak" }).click();
  await expect(regions.getByRole("button", { name: "Sabah and Sarawak" })).toHaveAttribute("aria-pressed", "true");
  const borneo = await viewBox(page);
  expect(borneo[0]).toBeGreaterThan(300);

  // Drag to pan: dragging left moves the view east. A drag does not select.
  const box = (await mapSvg(page).boundingBox())!;
  const y = box.y + box.height * 0.9;
  await page.mouse.move(box.x + box.width * 0.6, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, y, { steps: 5 });
  await page.mouse.up();
  expect((await viewBox(page))[0]).toBeGreaterThan(borneo[0]!);
  await expect(mapSvg(page).getByTestId("selection-outline")).toHaveCount(0);

  await page.getByRole("button", { name: "Reset view" }).click();
  expect(await viewBox(page)).toEqual(start);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("a tap selects a state, a drag pans the map, and the next tap still selects", async ({ page }) => {
    const perak = await spotOn(stateButton(page, "Perak"));
    await page.touchscreen.tap(perak.x, perak.y);
    await expectPanelFor(page, "Perak");

    const before = await viewBox(page);
    const box = (await mapSvg(page).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const y = box.y + box.height * 0.95;
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await touch("touchStart", box.x + box.width * 0.7);
    for (let i = 1; i <= 5; i++) await touch("touchMove", box.x + box.width * (0.7 - i * 0.06));
    // Hold still before lifting, as a person does at the end of a drag; a
    // release at full speed makes the browser spend the next tap stopping a fling.
    await page.waitForTimeout(200);
    await touch("touchMove", box.x + box.width * 0.4);
    await touch("touchEnd", 0);
    expect((await viewBox(page))[0]).toBeGreaterThan(before[0]!);
    // Still Perak: the drag did not select or clear anything.
    await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("Perak");

    // The next tap after a drag still selects.
    const pahang = await spotOn(stateButton(page, "Pahang"));
    await page.touchscreen.tap(pahang.x, pahang.y);
    await expectPanelFor(page, "Pahang");
  });
});

test("a marker opens a summary card that links to the parcel's assessment", async ({ page }) => {
  const marker = mapSvg(page).locator('[data-parcel-id="DL-KDH-003"]');
  await expect(marker).toHaveAttribute("aria-label", /^Parcel DL-KDH-003, .*, Kedah: (Idle \(circle\)|Underutilised \(diamond\)|Utilised \(square\)|Unknown \(triangle\)), /);

  await marker.click();
  const card = page.getByRole("dialog", { name: "Parcel DL-KDH-003" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Close the summary of parcel DL-KDH-003" })).toBeFocused();
  await expect(card).toContainText(/Suggested for review: |Further review needed/);

  // Escape closes it and returns focus to the marker; Enter opens it again.
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(marker).toBeFocused();
  await page.keyboard.press("Enter");
  await card.getByRole("link", { name: "Open the assessment for DL-KDH-003" }).click();
  await expect(page).toHaveURL(/\/assessment\/DL-KDH-003$/);
});

test("markers can be hidden, and parcels without a location are listed", async ({ page }) => {
  const placed = OVERVIEW.filter((p) => p.location !== null).length;
  await expect(mapSvg(page).locator("[data-parcel-id]")).toHaveCount(placed);
  await expect(page.getByText("Not on the map (location not recorded):")).toContainText("DL-SBH-010");
  await page.getByLabel("Show parcels").uncheck();
  await expect(mapSvg(page).locator("[data-parcel-id]")).toHaveCount(0);
});

test("shading switches between hectares and parcel count, with a legend for each", async ({ page }) => {
  const legend = page.getByRole("list", { name: /^Legend:/ });
  await expect(legend).toContainText("Idle and underutilised hectares");
  await expect(legend).toContainText("20 ha or more");
  // Since ticket 36 no single state is sure to change band, so compare them all.
  const fills = () => mapSvg(page).locator("path[data-state]").evaluateAll((paths) => paths.map((p) => p.getAttribute("fill")));
  const byHectares = await fills();
  await page.getByText("Parcel count", { exact: true }).click();
  await expect(legend).toContainText("Idle and underutilised parcels");
  await expect(legend).toContainText("4 or more parcels");
  expect(await fills()).not.toEqual(byHectares);
});

test("the table view shows the same figures as the map, and selects states too", async ({ page }) => {
  await page.getByRole("button", { name: "View as table" }).click();
  await expect(page.getByRole("button", { name: "View as table" })).toHaveAttribute("aria-pressed", "true");
  const table = page.getByRole("table", { name: /table view of the map/ });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(17);
  for (const [i, r] of ROWS.entries()) {
    const cells = (await rows.nth(i).locator("th, td").allInnerTexts()).map((t) => t.trim());
    expect(cells).toEqual([
      r.state,
      `${r.idle.parcels} · ${formatHectares(r.idle.ha)}`,
      `${r.underutilised.parcels} · ${formatHectares(r.underutilised.ha)}`,
      formatHectares(r.combined.ha),
      `${r.all.parcels} · ${formatHectares(r.all.ha)}`,
    ]);
  }
  await table.getByRole("button", { name: "Sabah", exact: true }).click();
  await expectPanelFor(page, "Sabah");

  // Back to the map: the selection stays, and the map's accessible names carry the same figures.
  await page.getByRole("button", { name: "View as table" }).click();
  await expect(stateButton(page, "Sabah")).toHaveAttribute("aria-pressed", "true");

  // No approval wording anywhere the map puts text: the table, the panel and a parcel card.
  await mapSvg(page).locator('[data-parcel-id="DL-KDH-003"]').click();
  await page.getByRole("button", { name: "View as table" }).click();
  expect(await page.getByRole("region", { name: "Idle and underutilised land by state" }).innerText()).not.toMatch(BANNED);
});

test("the map follows the page's filters, and a state filter selects that state", async ({ page }) => {
  await page.goto("/?ministry=KPM");
  await hydrated(page);
  const kpm = expectedRows({ ministry: "KPM" });
  const johor = row("Johor", kpm);
  await expect(mapSvg(page).getByRole("button", { name: stateAccessibleName(johor), exact: true })).toHaveCount(1);
  await expect(mapSvg(page).locator("[data-parcel-id]")).toHaveCount(applyFilters(OVERVIEW, { ...EMPTY_FILTERS, ministry: "KPM" }).filter((p) => p.location).length);

  await page.goto("/?state=Pahang");
  await hydrated(page);
  await expectPanelFor(page, "Pahang", expectedRows({ state: "Pahang" }));
  // Choosing another state leaves the URL's filter as it is.
  await page.getByRole("button", { name: "View as table" }).click();
  await page.getByRole("table").getByRole("button", { name: "Johor", exact: true }).click();
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("Johor");
  await expect(page).toHaveURL(/\?state=Pahang$/);
});
