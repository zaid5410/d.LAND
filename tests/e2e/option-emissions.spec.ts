import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Likely emissions by option, against retain (ticket 46; ARCHITECTURE.md
// §10.11, D32). Runs at 1280 px and 360 px, signed in as the test admin, and
// for some tests as the test user. Each width edits its own parcel, which no
// other journey uses, and leaves it back as seeded: with no estimates. They
// move no outcome or count, so it can run beside the other journeys.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];
/** Seeded: complete on every option, a baseline with no figure, and a gap on an option. Only read here. */
const FULL = "DL-SWK-034";
const NO_BASELINE_FIGURES = "DL-KTN-013";
const GAP = "DL-SBH-021";
const ESTIMATED = "DL-WPK-050";
/** Both have a retain and a repurpose option, in that order. */
const target = () => (test.info().project.name.endsWith("360") ? "DL-MLK-027" : "DL-SEL-017");

/** Puts the parcel back as seeded (no estimates or benefits), with no history. */
async function reset(id: string): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [id]);
    await client.query("DELETE FROM option_emissions WHERE parcel_id = $1", [id]);
    await client.query("UPDATE options SET resilience_benefits = '{}' WHERE parcel_id = $1", [id]);
    await client.query("UPDATE parcels SET version = 0, updated_at = NULL, updated_by = NULL WHERE id = $1", [id]);
    await client.query("COMMIT");
  });
}

const comparison = (page: Page) => page.getByRole("table", { name: "Each option compared with the retain baseline" });
const emissions = (page: Page) => page.getByRole("table", { name: "Likely emissions of each option, by source, beside retain" });
const source = (page: Page, name: string) => emissions(page).getByRole("row", { name: new RegExp(`^${name}`) }).locator("td");
const part = (page: Page, name: string) => page.getByTestId("reductions").getByRole("region", { name });
const saveButton = (page: Page) => page.getByRole("button", { name: "Save options and evidence" });

/** The gates, scores and costs of every option: what the estimates must not move. */
async function resultText(page: Page): Promise<string[]> {
  await expect(comparison(page)).toBeVisible();
  return [...(await comparison(page).locator("tr").allInnerTexts()), await page.getByRole("region", { name: "Comparison highlights" }).innerText()];
}

async function fill(option: Locator, tonnes: string, reason: string, evidence: string | null) {
  await option.getByLabel("Operations: tCO₂e a year").fill(tonnes);
  await option.getByLabel("Operations emissions: reason").fill(reason);
  if (evidence) await option.getByRole("group", { name: "Operations emissions: evidence cited" }).getByRole("checkbox", { name: evidence }).check();
}

async function saveAndWait(page: Page) {
  await saveButton(page).click();
  await expect(page.getByTestId("edit-notice")).toContainText("Saved.");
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

  test("records an estimate, then the baseline's, with the same result, then reverts", async ({ page }) => {
    test.slow();
    const id = target();
    await page.goto(`/scenarios/${id}`);
    await expect(source(page, "Operations")).toHaveText(["Not assessed", "Not assessedNot compared: not assessed for either"]);
    const before = await resultText(page);

    // An estimate without evidence is refused beside the field; what was typed stays.
    await page.goto(`/admin/parcels/${id}/edit?tab=options`);
    await hydrated(saveButton(page));
    const options = page.getByTestId("option-section");
    await fill(options.nth(1), "12", "Lighting and upkeep (invented)", null);
    await saveButton(page).click();
    await expect(options.nth(1).getByRole("group", { name: "Operations emissions: evidence cited" })).toContainText(
      "Cite at least one evidence item for this estimate.",
    );
    const summary = page.getByTestId("options-error-summary");
    await expect(summary).toBeFocused();
    await expect(summary).toContainText("Operations emissions evidence");
    await expect(options.nth(1).getByLabel("Operations: tCO₂e a year")).toHaveValue("12");
    await expectNoViolations(page);

    // With evidence it saves, and the preview shows no change.
    await fill(options.nth(1), "12", "Lighting and upkeep (invented)", "E6");
    await options.nth(1).getByLabel("Climate resilience benefits").fill("Shade trees (invented)");
    await expect(page.getByTestId("outcome-announcement")).toContainText("Outcome preview: no change.");
    await saveAndWait(page);
    await expect(page.getByTestId("history-entry").first()).toContainText("Operations emissions: Not assessed → 12 tCO₂e a year");

    await page.goto(`/scenarios/${id}`);
    await expect(source(page, "Operations")).toHaveText(["Not assessed", "12 tCO₂e a yearNot compared: not assessed for the baseline"]);
    await expect(part(page, "Possible future reductions (modelled)")).toContainText("Not assessed: no source has an estimate for both this option and retain.");
    await expect(part(page, "Climate resilience benefits")).toContainText("Shade trees (invented)");
    expect(await resultText(page)).toEqual(before);

    // The baseline's estimate shows the difference in words, and a lower figure is a possible reduction.
    await page.goto(`/admin/parcels/${id}/edit?tab=options`);
    await hydrated(saveButton(page));
    await fill(options.nth(0), "14.5", "Generator fuel (invented)", "E6");
    await saveAndWait(page);
    await page.goto(`/scenarios/${id}`);
    await expect(source(page, "Operations")).toHaveText(["14.5 tCO₂e a year", "12 tCO₂e a year2.5 tCO₂e a year less than retain"]);
    await expect(part(page, "Possible future reductions (modelled)").getByRole("listitem")).toHaveText(["Operations: 2.5 tCO₂e a year less than retain"]);
    await expect(part(page, "Measured operational reductions")).toContainText("Not assessed: nothing has been measured.");
    expect(await resultText(page)).toEqual(before);
    await expectNoViolations(page);

    // Back to the original.
    await page.goto(`/admin/parcels/${id}/edit?tab=options`);
    const revert = page.getByRole("button", { name: "Revert to original" });
    await hydrated(revert);
    await revert.click();
    await expect(page.getByTestId("revert-question")).toContainText("no likely emissions or climate resilience benefits, so those recorded here will be cleared");
    await page.getByRole("group", { name: "Confirm revert to original" }).getByRole("button", { name: /revert/i }).click();
    await expect(page.getByTestId("edit-notice")).toContainText("Reverted");
    await page.goto(`/scenarios/${id}`);
    await expect(source(page, "Operations")).toHaveText(["Not assessed", "Not assessedNot compared: not assessed for either"]);
  });
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  for (const [name, id] of [
    ["complete estimates", FULL],
    ["a baseline that is not assessed", NO_BASELINE_FIGURES],
    ["a gap on an option", GAP],
  ] as const) {
    test(`reads ${name}, and the page passes the accessibility check`, async ({ page }) => {
      await page.goto(`/scenarios/${id}`);
      await expect(emissions(page).getByRole("rowheader")).toHaveText([
        "One-off emissions (tCO₂e)",
        "Land clearing",
        "Construction",
        "Infrastructure",
        "Yearly emissions (tCO₂e a year)",
        "Operations",
      ]);
      await expect(page.getByTestId("emissions").getByRole("textbox")).toHaveCount(0);
      await expect(page.getByRole("link", { name: /^Edit/ })).toHaveCount(0);
      await expectNoViolations(page);
    });
  }

  test("hiding an option hides it in both tables and below them", async ({ page }) => {
    await page.goto(`/scenarios/${FULL}`);
    const choice = page.getByRole("group", { name: "Options shown" }).getByRole("checkbox", { name: "Repurpose" });
    await hydrated(choice);
    for (const place of [comparison(page), emissions(page), page.getByTestId("emissions-reasons"), page.getByTestId("reductions")]) {
      await expect(place).toContainText("Repurpose");
    }
    await choice.uncheck();
    for (const place of [comparison(page), emissions(page), page.getByTestId("emissions-reasons"), page.getByTestId("reductions")]) {
      await expect(place).not.toContainText("Repurpose");
    }
    // The blocked option stays, and stays marked.
    await expect(emissions(page).getByRole("columnheader", { name: /Consider disposal/ })).toContainText("Restricted");
    await expect(part(page, "Possible future reductions (modelled)")).toContainText("Consider disposal (Restricted at Gate 1)");
  });

  test("an estimated lot shows Not assessed for every source and option, and links to its climate screening", async ({ page }) => {
    await page.goto(`/scenarios/${ESTIMATED}`);
    for (const name of ["Land clearing", "Construction", "Infrastructure", "Operations"]) {
      await expect(source(page, name)).toHaveText(["Not assessed", "Not assessedNot compared: not assessed for either"]);
    }
    await expectNoViolations(page);
    await page.getByRole("link", { name: `Climate screening of ${ESTIMATED}` }).click();
    await expect(page).toHaveURL(new RegExp(`/assessment/${ESTIMATED}#screening$`));
  });

  test("the Options and evidence tab is not found", async ({ page }) => {
    const response = await page.goto(`/admin/parcels/${target()}/edit?tab=options`);
    expect(response?.status()).toBe(404);
  });
});
