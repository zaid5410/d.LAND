import { expect, test, type Page } from "@playwright/test";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Assessment journey (ticket 16; ARCHITECTURE.md §8, §10.2, §12.3, D8). Runs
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

const panel = (page: Page) => page.getByRole("tabpanel");
const summary = (page: Page) => page.getByRole("region", { name: /^(Suggested for review|Further review)/ });
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

async function expectCommon(page: Page) {
  await expect(page.getByText(BANNER)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByTestId("scoring-version")).toHaveText(VERSION);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
}

test("DL-SEL-001 shows a suggested option with its three gates (Assessment)", async ({ page }) => {
  await page.goto("/assessment/DL-SEL-001");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Decision matrix · DL-SEL-001");
  await expect(page.getByText("Petaling, Selangor · KPM · 4.2 ha · Idle · Holding cost RM 86,000 a year")).toBeVisible();

  // The suggested option is shown in detail by default.
  await expect(page.getByRole("tab")).toHaveCount(4);
  await expect(tab(page, "Repurpose")).toHaveAttribute("aria-selected", "true");
  await expect(panel(page).getByText("Eligible for comparative appraisal · not a legal approval")).toBeVisible();
  const checks = panel(page).getByRole("table", { name: /^Gate 1 checks for Repurpose/ });
  await expect(checks.locator("tbody tr")).toHaveCount(6);
  await expect(checks.getByRole("link").first()).toHaveAttribute("href", "/land?parcel=DL-SEL-001");

  const scorecard = panel(page).getByRole("table", { name: /^Gate 2 scorecard for Repurpose/ });
  await expect(scorecard.getByRole("row", { name: /^Total/ })).toContainText("79");
  await expect(panel(page).getByText("High band")).toBeVisible();
  await expect(panel(page)).toContainText("Consider disposal not assessed: blocked at Gate 1");
  await expect(panel(page)).toContainText("Tracked in the action tracker");

  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("Suggested for review: Repurpose");
  await expect(summary(page)).toContainText("highest complete score among eligible options (79, high). Not an approval.");
  await expect(summary(page)).toContainText("Funding is unconfirmed.");
  await expect(page.getByText(/blocked at Gate 1\. A score cannot override Gate 1\./)).toHaveCount(0);
  await expectCommon(page);
});

test("DL-WPK-002 shows the blocked state with its failed check and no score (AssessmentBlocked)", async ({ page }) => {
  await page.goto("/assessment/DL-WPK-002");
  await expect(page.getByText("2 options blocked at Gate 1. A score cannot override Gate 1.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Blocking checks" })).toContainText(
    "Repurpose: Rights and encroachment fail",
  );

  // The blocked option is shown by default, with the failed check and no score.
  await expect(tab(page, "Repurpose")).toHaveAttribute("aria-selected", "true");
  await expect(panel(page).getByText("Restricted", { exact: true })).toBeVisible();
  const failed = panel(page).getByRole("row", { name: /^Rights and encroachment/ });
  await expect(failed).toContainText("Fail");
  await expect(panel(page).getByRole("heading", { name: "Gate 2 · Not assessed" })).toBeVisible();
  await expect(panel(page).getByRole("list", { name: "Ratings on file for Repurpose" }).getByRole("listitem")).toHaveCount(5);
  await expect(panel(page)).not.toContainText("/ 100");
  await expect(panel(page)).not.toContainText("85");
  await expect(panel(page).getByRole("heading", { name: "Gate 3 · Who resolves the blocking issues?" })).toBeVisible();

  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("Further review: no option can be suggested yet.");
  await expect(summary(page).getByRole("list", { name: "Review flags" })).toHaveText(
    /Blocked at Gate 1\s*Verification required\s*Low score/,
  );
  await expect(page.getByRole("link", { name: "Compare scenarios" })).toHaveCount(0);
  await expectCommon(page);
});

test("the option picker switches and hides options, and survives a reload", async ({ page }) => {
  await page.goto("/assessment/DL-SEL-001");
  await tab(page, "Lease / shared use").click();
  await expect(page).toHaveURL(/\?option=DL-SEL-001-lease$/);
  await expect(panel(page).getByRole("table", { name: /^Gate 2 scorecard for Lease/ })).toBeVisible();
  await expect(panel(page)).toContainText("Moderate band");

  // Arrow keys move between tabs.
  await tab(page, "Lease / shared use").press("ArrowRight");
  await expect(tab(page, "Consider disposal")).toBeFocused();
  await expect(tab(page, "Consider disposal")).toHaveAttribute("aria-selected", "true");
  await expect(panel(page).getByRole("heading", { name: "Gate 2 · Not assessed" })).toBeVisible();
  await expect(page).toHaveURL(/\?option=DL-SEL-001-disposal$/);

  await page.reload();
  await expect(tab(page, "Consider disposal")).toHaveAttribute("aria-selected", "true");

  // Leaving out the shown option falls back to the suggested one.
  await page.getByRole("checkbox", { name: /^Consider disposal/ }).uncheck();
  await expect(tab(page, "Consider disposal")).toHaveCount(0);
  await expect(tab(page, "Repurpose")).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/hide=DL-SEL-001-disposal/);

  // At least one option always stays included.
  for (const name of [/^Retain/, /^Lease/]) await page.getByRole("checkbox", { name }).uncheck();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: /^Repurpose/ })).toBeDisabled();
  await expect(page.getByText("1 of 4 options included.")).toBeVisible();
  await expectCommon(page);
});

test("tie, missing-evidence and retain outcomes show their flags and rationale", async ({ page }) => {
  await page.goto("/assessment/DL-PHG-007");
  await expect(summary(page).getByRole("list", { name: "Review flags" })).toHaveText("Tied scores");
  await expect(summary(page)).toContainText("the engine does not choose between tied options");
  await expectCommon(page);

  await page.goto("/assessment/DL-KDH-003");
  await expect(summary(page).getByRole("list", { name: "Review flags" })).toHaveText("Missing evidence");
  await expect(summary(page)).toContainText("cannot be scored: no rating for");
  await expect(panel(page)).toContainText("Incomplete: not scored");
  await expect(panel(page)).toContainText("No partial total is shown");
  await expectCommon(page);

  await page.goto("/assessment/DL-JHR-004");
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText(
    "Suggested for review: Retain (strategic retention)",
  );
  await expect(summary(page)).toContainText("strategic retention is kept");
  await expectCommon(page);
});

test("every parcel has an assessment", async ({ page }) => {
  for (const id of PARCEL_IDS) {
    const response = await page.goto(`/assessment/${id}`);
    expect(response?.status(), id).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Decision matrix · ${id}`);
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await expect(summary(page)).toBeVisible();
    await expectCommon(page);
  }
});

test("an unknown parcel ID shows the not-found page", async ({ page }) => {
  const response = await page.goto("/assessment/DL-XXX-999");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByText(BANNER)).toBeVisible();
});
