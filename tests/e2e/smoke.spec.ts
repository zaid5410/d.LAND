import { expect, test } from "@playwright/test";

// Smoke test (ticket 12): the app starts and every page carries the
// synthetic-data banner (ARCHITECTURE.md §11). Replaced by one journey test
// per screen in tickets 14–19.

const BANNER = "Synthetic demonstration data — not for official decisions.";

test("the overview loads and shows the synthetic-data banner", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
});
