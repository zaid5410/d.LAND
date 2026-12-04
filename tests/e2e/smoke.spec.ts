import { expect, test, type Page } from "@playwright/test";

// Smoke test (tickets 12 and 13): every route starts, carries the
// synthetic-data banner (ARCHITECTURE.md §11, §12.3), sends the Content
// Security Policy, and loads without a CSP violation (§16). Unknown parcel IDs
// show the not-found page (§10.1).

const BANNER = "Synthetic demonstration data — not for official decisions.";

const ROUTES = [
  "/",
  "/land",
  "/assessment/DL-SEL-001",
  "/assessment/DL-WPK-002",
  "/scenarios/DL-SEL-001",
  "/states",
  "/actions",
  "/method",
];

const NOT_FOUND_ROUTES = ["/assessment/DL-XXX-999", "/scenarios/DL-XXX-999", "/no-such-page"];

/** Collects CSP violations reported by the page and console errors that mention CSP. */
async function watchForCspViolations(page: Page): Promise<string[]> {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/i.test(message.text())) {
      violations.push(message.text());
    }
  });
  await page.exposeFunction("__reportCspViolation", (text: string) => violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { __reportCspViolation: (text: string) => void }).__reportCspViolation(
        `${event.violatedDirective} blocked ${event.blockedURI || "inline content"}`,
      );
    });
  });
  return violations;
}

async function expectBanner(page: Page) {
  const banner = page.getByText(BANNER, { exact: true });
  await expect(banner).toBeVisible();
  await expect(banner).toHaveText(BANNER);
  await expect(page.getByText("Clickable mockup")).toHaveCount(0);
}

for (const route of ROUTES) {
  test(`${route} loads with the banner and no CSP violations`, async ({ page }) => {
    const violations = await watchForCspViolations(page);

    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["content-security-policy"]).toContain("default-src 'self'");

    await expectBanner(page);
    await expect(page.locator("h1")).toHaveCount(1);
    await page.waitForLoadState("networkidle");
    expect(violations).toEqual([]);
  });
}

for (const route of NOT_FOUND_ROUTES) {
  test(`${route} shows the not-found page with the banner`, async ({ page }) => {
    const violations = await watchForCspViolations(page);

    const response = await page.goto(route);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expectBanner(page);
    await page.waitForLoadState("networkidle");
    expect(violations).toEqual([]);
  });
}

test("the removed mockup route /land/no-results is gone", async ({ page }) => {
  const response = await page.goto("/land/no-results");
  expect(response?.status()).toBe(404);
});
