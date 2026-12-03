import { expect, test } from "@playwright/test";

// Ticket 12 smoke test: the app starts and every page carries the
// synthetic-data banner (ARCHITECTURE.md §11, §12.3).

const BANNER = "Synthetic demonstration data — not for official decisions.";

test("the overview page loads and shows the synthetic-data banner", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);

  const banner = page.getByText(BANNER, { exact: true });
  await expect(banner).toBeVisible();
  await expect(banner).toHaveText(BANNER);
});
