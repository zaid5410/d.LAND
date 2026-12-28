import { expect, test, type Page } from "@playwright/test";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Scenarios journey (ticket 17; ARCHITECTURE.md §8.4, §10.2, §12.3). Runs
// against the seeded synthetic data (data/parcels.json) at 1280 px.

const BANNER = "Synthetic demonstration data — not for official decisions.";
const VERSION = "2026-12-demo-1";

const PARCEL_IDS = [
  "DL-SEL-001",
  "DL-WPK-002",
  "DL-KDH-003",
  "DL-JHR-004",
  "DL-PRK-005",
  "DL-PNG-006",
  "DL-PHG-007",
  "DL-NSN-008",
  "DL-MLK-009",
  "DL-SBH-010",
  "DL-SWK-011",
  "DL-TRG-012",
];

const table = (page: Page) => page.getByRole("table", { name: "Each option compared with the retain baseline" });
const row = (page: Page, measure: string) => table(page).getByRole("row", { name: new RegExp(`^${measure}`) });
const headers = (page: Page) => table(page).locator("thead th");

async function expectCommon(page: Page) {
  await expect(page.getByText(BANNER)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByTestId("scoring-version")).toHaveText(VERSION);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
}

test("DL-SEL-001 compares every option with retain (Scenarios)", async ({ page }) => {
  await page.goto("/scenarios/DL-SEL-001");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scenario comparison · DL-SEL-001");

  await expect(headers(page)).toHaveText([
    "Measure",
    "BaselineRetain",
    "Suggested for reviewRepurpose",
    "AlternativeLease / shared use",
    "RestrictedConsider disposal",
  ]);
  await expect(row(page, "Gate 1").locator("td")).toHaveText(["Eligible", "Eligible", "Eligible", "Restricted: Title conditions"]);
  await expect(row(page, "Gate 2 score").locator("td")).toHaveText([
    "49 · low",
    "79 · high",
    "61 · moderate",
    "Not assessed: blocked at Gate 1",
  ]);
  await expect(row(page, "Change vs baseline").locator("td")).toHaveText([
    "Baseline",
    "+30 points",
    "+12 points",
    "Not compared: blocked at Gate 1",
  ]);
  await expect(row(page, "One-off cost \\(indicative / modelled\\)").locator("td")).toHaveText([
    "RM 0",
    "RM 3,800,000",
    "RM 400,000",
    "RM 0",
  ]);
  await expect(row(page, "Annual net cost \\(indicative / modelled\\)").locator("td")).toHaveText([
    "RM 86,000 a year",
    "RM 120,000 a year",
    "-RM 95,000 a year (net income)",
    "Not recorded",
  ]);
  await expect(row(page, "Funding status").locator("td")).toHaveText(["Not required", "Unconfirmed", "Identified (simulated)", "Not required"]);
  await expect(page.getByRole("list", { name: "Non-monetised impacts of Repurpose" }).getByRole("listitem")).toHaveText([
    "Community cohesion",
    "Youth programmes",
    "Inclusion",
  ]);
  await expect(page.getByRole("list", { name: "Key risks of Consider disposal" })).toContainText("Breach of title condition");

  const highlights = page.getByRole("region", { name: "Comparison highlights" });
  await expect(highlights).toContainText("Repurpose · 79");
  await expect(highlights).toContainText("+30 points against retain.");
  await expect(highlights).toContainText("RM 3,800,000 capital");
  await expect(page.getByText(/^Consider disposal is restricted at Gate 1/)).toBeVisible();
  await expect(page.getByText("Non-monetised impacts are listed separately and never converted to money.", { exact: false })).toBeVisible();

  const watch = page.getByRole("region", { name: "Future uncertainties to watch" });
  await expect(watch.getByRole("heading", { name: "Uncertainties", exact: true })).toBeVisible();
  await expect(watch).toContainText("Funding is unconfirmed.");

  await expect(page.getByRole("link", { name: "Back to decision matrix" })).toHaveAttribute("href", "/assessment/DL-SEL-001");
  await expect(page.getByRole("link", { name: "Record next action" })).toHaveAttribute("href", "/actions");
  await expectCommon(page);
});

test("the column toggle hides an option, survives a reload and keeps the baseline", async ({ page }) => {
  await page.goto("/scenarios/DL-SEL-001");
  const options = page.getByRole("group", { name: "Options shown" });
  await expect(options.getByRole("checkbox", { name: /^Retain/ })).toBeDisabled();

  // Keyboard-operable: Space toggles the focused checkbox.
  const lease = options.getByRole("checkbox", { name: "Lease / shared use" });
  await lease.focus();
  await page.keyboard.press("Space");
  await expect(lease).not.toBeChecked();
  await expect(page).toHaveURL(/\?hide=DL-SEL-001-lease$/);
  await expect(headers(page)).toHaveCount(4);
  await expect(table(page)).not.toContainText("Lease / shared use");

  await page.reload();
  await expect(options.getByRole("checkbox", { name: "Lease / shared use" })).not.toBeChecked();
  await expect(headers(page)).toHaveCount(4);

  await options.getByRole("checkbox", { name: "Lease / shared use" }).check();
  await expect(page).toHaveURL(/\/scenarios\/DL-SEL-001$/);
  await expect(headers(page)).toHaveCount(5);
});

test("a hide list naming the baseline still shows the baseline", async ({ page }) => {
  await page.goto("/scenarios/DL-SEL-001?hide=DL-SEL-001-retain,DL-SEL-001-repurpose");
  await expect(headers(page)).toHaveText(["Measure", "BaselineRetain", "AlternativeLease / shared use", "RestrictedConsider disposal"]);
});

test("DL-WPK-002 marks both blocked options and shows no score for them", async ({ page }) => {
  await page.goto("/scenarios/DL-WPK-002");
  await expect(headers(page)).toHaveText(["Measure", "BaselineRetain", "RestrictedRepurpose", "Verification requiredLease / shared use"]);
  await expect(row(page, "Gate 2 score").locator("td")).toHaveText([
    "44 · low",
    "Not assessed: blocked at Gate 1",
    "Not assessed: blocked at Gate 1",
  ]);
  // Costs are still shown for blocked options (§8.4).
  await expect(row(page, "One-off cost \\(indicative / modelled\\)").locator("td").nth(1)).toHaveText("RM 95,000,000");
  await expect(page.getByRole("region", { name: "Comparison highlights" })).toContainText("None against retain");
  await expectCommon(page);
});

test("DL-PHG-007 shows a tie without choosing one side", async ({ page }) => {
  await page.goto("/scenarios/DL-PHG-007");
  await expect(page.getByRole("region", { name: "Comparison highlights" })).toContainText("Repurpose and Lease / shared use · 72");
  await expect(page.getByText("Tied: the engine does not choose between them.")).toBeVisible();
  await expect(table(page)).not.toContainText("Suggested for review");
});

test("a long highlight, such as two tied options, wraps inside its card", async ({ page }) => {
  await page.goto("/scenarios/DL-PHG-007");
  const value = page.getByRole("region", { name: "Comparison highlights" }).getByText("Repurpose and Lease / shared use · 72");
  for (const width of [1280, 1024, 768, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(value).toBeVisible();
    expect(await value.evaluate((el) => el.scrollWidth - el.clientWidth), `at ${width} px`).toBeLessThanOrEqual(0);
  }
});

for (const id of PARCEL_IDS) {
  test(`${id} renders a comparison against retain`, async ({ page }) => {
    await page.goto(`/scenarios/${id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Scenario comparison · ${id}`);
    await expect(headers(page).nth(1)).toContainText("Baseline");
    await expect(row(page, "Change vs baseline").locator("td").first()).toHaveText("Baseline");
    await expectCommon(page);
  });
}

test("an unknown parcel shows the not-found page", async ({ page }) => {
  const response = await page.goto("/scenarios/DL-XXX-999");
  expect(response?.status()).toBe(404);
});
