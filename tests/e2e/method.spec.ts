import { expect, test } from "@playwright/test";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { DIMENSION_LONG_LABELS } from "@/lib/method";
import { DIMENSIONS } from "@/lib/types";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Method & limits journey (ticket 19; ARCHITECTURE.md §8.1, §10.1, §12.3).
// Runs at 1280 px and 360 px. Expected weights and version are read from
// SCORING_CONFIG, so the test checks the page renders the config itself.

const BANNER = "Synthetic demonstration data — not for official decisions.";

test("Method page renders the scoring configuration and the limits", async ({ page }) => {
  await page.goto("/method");

  await expect(page.getByText(BANNER)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Method and limitations");
  await expect(page.getByTestId("scoring-version")).toHaveText(SCORING_CONFIG.version);
  await expect(page.getByText(SCORING_CONFIG.status, { exact: false })).toBeVisible();

  const weights = page.getByRole("table", { name: "Gate 2 weights" });
  for (const d of DIMENSIONS) {
    await expect(weights.getByRole("row", { name: DIMENSION_LONG_LABELS[d] })).toContainText(`${SCORING_CONFIG.weights[d]}%`);
  }

  for (const heading of ["Taxonomy", "Three gates, applied to each option", "Bands and rules", "Carbon and climate screening", "Data and provenance", "Human oversight and limits"]) {
    await expect(page.getByRole("heading", { level: 2, name: heading })).toBeVisible();
  }
  await expect(page.getByText(`${SCORING_CONFIG.bands.high} to 100`)).toBeVisible();
  await expect(page.getByText("Coded rules represent a proposed process; they are not legal authority.")).toBeVisible();
  await expect(page.getByText(/held in a demonstration database/)).toBeVisible();
  await expect(page.getByText(/Action tracker edits are shared .* not audited/)).toBeVisible();

  const body = await page.locator("body").innerText();
  expect(body).not.toMatch(BANNED);
  // No sideways page scroll at either width; wide tables scroll inside their own box.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the footer links back to the overview from the method page, and to the method page elsewhere", async ({ page }) => {
  await page.goto("/method");
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "Back to overview" })).toHaveAttribute("href", "/");
  await expect(footer.getByRole("link", { name: "Method & limits" })).toHaveCount(0);

  await page.goto("/");
  await expect(footer.getByRole("link", { name: "Method & limits" })).toHaveAttribute("href", "/method");
});
