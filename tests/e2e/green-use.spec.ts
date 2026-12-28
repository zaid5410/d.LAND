import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Green and interim use labels on options (ticket 47; ARCHITECTURE.md §10.11,
// D33). Runs at 1280 px and 360 px, signed in as the test admin, and for some
// tests as the test user. Each width edits its own parcel, which no other
// journey uses, and leaves it back as seeded: with no label. A label moves no
// outcome or count, so it can run beside the other journeys.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];
/** Seeded with a temporary community use on its lease option. Only read here. */
const SEEDED = "DL-WPK-029";
/** Both have a retain and a repurpose option, in that order. DL-PHG-037's repurpose option is blocked at Gate 1. */
const target = () => (test.info().project.name.endsWith("360") ? "DL-PHG-037" : "DL-TRG-040");

/** Puts the parcel back as seeded (no label), with no history. */
async function reset(id: string): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [id]);
    await client.query("UPDATE options SET green_use = NULL WHERE parcel_id = $1", [id]);
    await client.query("UPDATE parcels SET version = 0, updated_at = NULL, updated_by = NULL WHERE id = $1", [id]);
    await client.query("COMMIT");
  });
}

const comparison = (page: Page) => page.getByRole("table", { name: "Each option compared with the retain baseline" });
const heading = (page: Page, name: string) => comparison(page).getByRole("columnheader", { name: new RegExp(name) });
const card = (page: Page, name: string) => page.getByRole("group", { name: "Select options to include" }).locator("label", { hasText: name });
const saveButton = (page: Page) => page.getByRole("button", { name: "Save options and evidence" });

/** The gates, scores and costs of every option: what a label must not move. */
async function scenarioResult(page: Page, id: string): Promise<string[]> {
  await page.goto(`/scenarios/${id}`);
  await expect(comparison(page)).toBeVisible();
  return [...(await comparison(page).locator("tbody tr").allInnerTexts()), await page.getByRole("region", { name: "Comparison highlights" }).innerText()];
}

/** Each option's gate results in the picker, and the decision summary. */
async function assessmentResult(page: Page, id: string): Promise<string[]> {
  await page.goto(`/assessment/${id}`);
  const gates = page.getByRole("group", { name: "Select options to include" }).getByText(/^(Gate 1: |Not assessed|Incomplete|\d+ · )/);
  await expect(gates.first()).toBeVisible();
  return [...(await gates.allInnerTexts()), await page.getByRole("heading", { name: /^(Suggested for review|Further review)/ }).first().innerText()];
}

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.describe("signed in as the test admin", () => {
  test.beforeAll(async () => reset(target()));
  test.afterAll(async () => reset(target()));

  test("refuses two labels, sets one that shows beside the pathway with the same result, and undoes it", async ({ page }) => {
    test.slow();
    const id = target();
    const before = { scenarios: await scenarioResult(page, id), assessment: await assessmentResult(page, id) };
    await expect(page.getByText("Green or interim use")).toHaveCount(0);

    await page.goto(`/admin/parcels/${id}/edit?tab=options`);
    await hydrated(saveButton(page));
    const option = page.getByTestId("option-section").nth(1);
    const use = option.getByLabel("Green or interim use");
    const date = option.getByLabel("Review date");
    const pathway = option.getByLabel("Pathway");
    await expect(use).toHaveValue("");
    const seededDate = await date.inputValue();

    // A temporary community use needs a review date.
    await use.selectOption({ label: "Temporary community use" });
    await date.fill("");
    await saveButton(page).click();
    await expect(page.getByTestId("options-error-summary")).toBeFocused();
    await expect(date).toHaveAccessibleDescription(/Enter a review date: a temporary community use needs one/);
    await expectNoViolations(page);
    await date.fill(seededDate);

    // A disposal option cannot carry a label.
    await use.selectOption({ label: "Habitat" });
    await pathway.selectOption({ label: "Consider disposal" });
    await saveButton(page).click();
    await expect(page.getByTestId("options-error-summary")).toContainText("Green or interim use");
    await expect(use).toHaveAccessibleDescription(/A Consider disposal option cannot carry a green or interim use/);
    await expectNoViolations(page);
    await pathway.selectOption({ label: "Repurpose" });

    // On a repurpose option it saves, and the preview shows no change.
    await expect(page.getByTestId("outcome-announcement")).toContainText("Outcome preview: no change.");
    await saveButton(page).click();
    await expect(page.getByTestId("edit-notice")).toContainText("Saved.");
    await expect(page.getByTestId("history-entry").first()).toContainText("Green or interim use: None → Habitat");
    await expectNoViolations(page);

    expect(await scenarioResult(page, id)).toEqual(before.scenarios);
    await expect(heading(page, "Repurpose")).toContainText("Habitat");
    await expect(heading(page, "Retain")).not.toContainText("Habitat");
    await expectNoViolations(page);

    expect(await assessmentResult(page, id)).toEqual(before.assessment);
    await expect(card(page, "Repurpose")).toContainText("Habitat");
    await expect(page.getByRole("tab", { name: "Repurpose Green or interim use: Habitat" })).toBeVisible();
    await expect(card(page, "Retain")).not.toContainText("Habitat");
    await expectNoViolations(page);

    // Undo removes it.
    await page.goto(`/admin/parcels/${id}/edit?tab=options`);
    const undo = page.getByRole("button", { name: /^Undo the latest change: Option .*Green or interim use/ });
    await hydrated(undo);
    await undo.click();
    await expect(page.getByTestId("edit-notice")).toContainText("Undone.");
    await expect(page.getByTestId("option-section").nth(1).getByLabel("Green or interim use")).toHaveValue("");
    await page.goto(`/scenarios/${id}`);
    await expect(heading(page, "Repurpose")).toBeVisible();
    await expect(heading(page, "Repurpose")).not.toContainText("Habitat");
  });
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("sees the label beside the pathway name, with no way to change it", async ({ page }) => {
    await page.goto(`/assessment/${SEEDED}`);
    await expect(card(page, "Lease / shared use")).toContainText("Temporary community use");
    await expect(page.getByLabel("Green or interim use", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Edit parcel" })).toHaveCount(0);
    await expectNoViolations(page);

    await page.goto(`/scenarios/${SEEDED}`);
    await expect(heading(page, "Lease / shared use")).toContainText("Temporary community use");
    await expect(page.getByRole("combobox")).toHaveCount(0);
    await expectNoViolations(page);

    const response = await page.goto(`/admin/parcels/${SEEDED}/edit?tab=options`);
    expect(response?.status()).toBe(404);
  });

  test("the Method page lists the five labels", async ({ page }) => {
    await page.goto("/method");
    const section = page.getByTestId("screening-method");
    await expect(section.getByRole("heading", { name: "Green and interim use labels" })).toBeVisible();
    for (const label of ["Green space", "Flood retention", "Green corridor", "Habitat", "Temporary community use"]) {
      await expect(section.getByRole("term").filter({ hasText: new RegExp(`^${label}$`) })).toBeVisible();
    }
    await expect(section).toContainText("A label earns no points and passes no check.");
  });
});
