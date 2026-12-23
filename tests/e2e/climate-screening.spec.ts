import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// The carbon and climate screening (ticket 45; ARCHITECTURE.md §10.11, D31).
// Runs at 1280 px and 360 px, signed in as the test admin, and for one test as
// the test user. Each width screens its own parcel, which no other journey
// uses, and leaves it back as seeded: with no screening. A screening moves no
// outcome or count, so it can run beside the other journeys.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];
const CONDITIONS = ["Vegetation", "Soil", "Drainage", "Flood exposure", "Heat", "Ecological value", "Surrounding land use"];
/** Seeded with all seven conditions, and with some. Only read here. */
const FULL = "DL-SBH-021";
const PARTIAL = "DL-PHG-022";
const ESTIMATED = "DL-WPK-050";
const target = () => (test.info().project.name.endsWith("360") ? "DL-WPK-029" : "DL-JHR-019");

/** Puts the parcel back as seeded (no screening), with no history. */
async function reset(id: string): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [id]);
    await client.query("DELETE FROM screening_findings WHERE parcel_id = $1", [id]);
    await client.query("UPDATE parcels SET version = 0, updated_at = NULL, updated_by = NULL WHERE id = $1", [id]);
    await client.query("COMMIT");
  });
}

const panel = (page: Page) => page.getByTestId("screening");
const saveButton = (page: Page) => page.getByRole("button", { name: "Save climate screening" });

async function openTab(page: Page, id: string) {
  await page.goto(`/admin/parcels/${id}/edit?tab=screening`);
  await hydrated(saveButton(page));
}

/** The seven conditions in order, all "Not assessed". */
async function expectNothingAssessed(page: Page) {
  await expect(panel(page).getByRole("rowheader")).toHaveText(CONDITIONS);
  await expect(panel(page).getByText("Not assessed", { exact: true })).toHaveCount(7);
  await expect(panel(page).getByTestId("screening-coverage")).toHaveText("0 of 7 conditions assessed; 7 not assessed");
}

/** Every option's gate status, score and band, and the decision summary: what the screening must not move. */
async function outcomeText(page: Page): Promise<string[]> {
  const options = page.locator('section[aria-labelledby="opt-h"]');
  const summary = page.locator('section[aria-labelledby="sum-h"]');
  const scorecard = page.getByRole("table", { name: /^Gate 2 scorecard/ });
  // The page arrives in parts. Text read from a part that is still hidden has
  // no line breaks, and a table that is not there yet has no rows.
  for (const part of [options, summary, scorecard.first()]) await expect(part).toBeVisible();
  return [
    await options.innerText(),
    await summary.innerText(),
    // The scorecard's points, without the rationale column that carries the coverage line.
    ...(await scorecard.locator("tr > :nth-child(-n+4)").allInnerTexts()),
  ];
}

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  // Wide tables scroll inside their own box: the page itself never scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.describe("signed in as the test admin", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(async () => reset(target()));
  test.afterAll(async () => reset(target()));

  test("screens a parcel: refused without evidence, saved with it, with the same outcome, then undone", async ({ page }) => {
    const id = target();
    await page.goto(`/assessment/${id}`);
    await expectNothingAssessed(page);
    await expect(panel(page)).toContainText("This screening supports the sustainability rating. It is not a score and does not change the result.");
    const before = await outcomeText(page);
    await panel(page).getByRole("link", { name: "Edit screening" }).click();
    await hydrated(saveButton(page));

    // High concern with a reason and no evidence is refused beside the field; what was typed stays.
    const level = page.getByLabel("Flood exposure: level of concern");
    const reason = page.getByLabel("Flood exposure: reason");
    await level.selectOption("high");
    await reason.fill("Floods most years (invented)");
    await saveButton(page).click();
    const evidence = page.getByRole("group", { name: "Flood exposure: evidence cited" });
    await expect(evidence).toContainText("Cite at least one evidence item for this level.");
    const summary = page.getByTestId("screening-error-summary");
    await expect(summary).toBeFocused();
    await expect(summary).toContainText("Flood exposure: evidence: Cite at least one evidence item for this level.");
    await expect(level).toHaveValue("high");
    await expect(reason).toHaveValue("Floods most years (invented)");
    await expectNoViolations(page);

    // Citing an item saves it, and it is the latest history entry.
    await evidence.getByRole("checkbox", { name: /^E5 / }).check();
    await expect(summary).toHaveCount(0);
    // While the save runs, the earlier "Nothing was saved" is gone. The save is
    // held here until that has been seen.
    await expect(page.getByTestId("edit-notice")).toContainText("Nothing was saved.");
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**/admin/parcels/${id}/edit**`, async (route) => {
      if (route.request().method() === "POST") await held;
      await route.continue();
    });
    await saveButton(page).click();
    await expect(page.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await expect(page.getByTestId("edit-notice")).toHaveText("");
    release();
    await expect(page.getByTestId("edit-notice")).toContainText("Saved.");
    await page.unroute(`**/admin/parcels/${id}/edit**`);
    await expect(page.getByTestId("history-entry").first()).toContainText("Screening, Flood exposure: Not assessed → High concern");

    // The original has no screening, so a revert would clear it, and says so.
    await page.getByRole("button", { name: "Revert to original" }).click();
    await expect(page.getByTestId("revert-question")).toContainText("the screening recorded here will be cleared");
    await page.getByRole("group", { name: "Confirm revert to original" }).getByRole("button", { name: "Cancel" }).click();

    // The panel shows it, and the scores and suggested pathway are the same.
    await page.goto(`/assessment/${id}`);
    const row = panel(page).getByRole("row", { name: /^Flood exposure/ });
    await expect(row).toContainText("High concern");
    await expect(row).toContainText("Floods most years (invented)");
    await expect(row.getByRole("link", { name: /^E5/ })).toBeVisible();
    await expect(panel(page).getByTestId("screening-coverage")).toHaveText("1 of 7 conditions assessed; 6 not assessed");
    expect(await outcomeText(page)).toEqual(before);
    // The sustainability rating links to it.
    await page.getByRole("link", { name: "Climate screening", exact: true }).first().click();
    await expect(page).toHaveURL(/#screening$/);
    await expect(panel(page).getByRole("heading", { name: "Carbon and climate screening" })).toBeInViewport();

    // The Options and evidence tab shows it for reference, and keeps the evidence it cites.
    await page.goto(`/admin/parcels/${id}/edit?tab=options`);
    await expect(page.getByTestId("screening-reference").first()).toContainText("1 of 7 conditions assessed; 6 not assessed");
    await expect(page.getByRole("button", { name: "Remove evidence E5" })).toBeDisabled();

    // Undo removes it.
    const undo = page.getByRole("button", { name: /^Undo the latest change: Screening, Flood exposure/ });
    await hydrated(undo);
    await undo.click();
    await expect(page.getByTestId("edit-notice")).toContainText("Undone.");
    await page.goto(`/assessment/${id}`);
    await expectNothingAssessed(page);
  });

  test("the tab passes the accessibility check with no error, by keyboard too", async ({ page }) => {
    await openTab(page, FULL);
    await expect(page.getByLabel("Soil: level of concern")).toHaveValue("high");
    await expectNoViolations(page);
    // Level, reason, then each evidence item, in order.
    await page.getByLabel("Heat: level of concern").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Heat: reason")).toBeFocused();
    await page.keyboard.press("Tab");
    const first = page.getByRole("group", { name: "Heat: evidence cited" }).getByRole("checkbox").first();
    await expect(first).toBeFocused();
    await page.keyboard.press("Space");
    await expect(first).toBeChecked();
  });
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  for (const [name, id, coverage] of [
    ["full", FULL, "7 of 7 conditions assessed"],
    ["partial", PARTIAL, "2 of 7 conditions assessed; 5 not assessed"],
  ] as const) {
    test(`sees a ${name} screening, with no edit link, and the page passes the accessibility check`, async ({ page }) => {
      await page.goto(`/assessment/${id}`);
      await expect(panel(page).getByTestId("screening-coverage")).toHaveText(coverage);
      await expect(panel(page).getByRole("rowheader")).toHaveText(CONDITIONS);
      await expect(panel(page).getByRole("link", { name: "Edit screening" })).toHaveCount(0);
      await expectNoViolations(page);
    });
  }

  test("an estimated lot shows all seven as Not assessed, and the page passes the accessibility check", async ({ page }) => {
    await page.goto(`/assessment/${ESTIMATED}`);
    await expect(page.getByTestId("estimate-note")).toBeVisible();
    await expectNothingAssessed(page);
    await expectNoViolations(page);
  });

  test("the Climate screening tab is not found", async ({ page }) => {
    const response = await page.goto(`/admin/parcels/${target()}/edit?tab=screening`);
    expect(response?.status()).toBe(404);
    await expect(saveButton(page)).toHaveCount(0);
  });
});
