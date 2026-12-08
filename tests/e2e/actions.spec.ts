import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { PARCEL_COUNT, PARCEL_IDS_BY_ID } from "./fixture";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Action tracker journey (ticket 18; ARCHITECTURE.md §10.4, §12.3). Runs
// against the seeded synthetic data at 1280 px and 360 px. The tests save and
// reset the shared action rows, so they run one after another, and each starts
// and ends with a reset (playwright.config.ts keeps the two widths apart).

test.describe.configure({ mode: "serial" });

const BANNER = "Synthetic demonstration data — not for official decisions.";
const CONFLICT = "This row was changed by someone else. Reload to see the latest version.";


const SEL_DEFAULT = [
  "Repurpose",
  "KPM Development Division",
  "Prepare a joint site validation note with JKPTG",
  "Not started",
  "31 Mar 2027",
  "Change in funding, required consents or evidence",
];

const table = (page: Page) => page.getByRole("table");
const row = (page: Page, id: string) => table(page).getByRole("row", { name: new RegExp(`^${id}\\b`) });
const cells = (page: Page, id: string) => row(page, id).getByRole("cell");
const editor = (page: Page, id: string) => page.getByRole("form", { name: `Edit action for ${id}` });
const summary = (page: Page) => page.getByTestId("edited-summary");

/**
 * A second, separate browser at the same width: no shared state, but signed
 * in as the same test user (ticket 21).
 */
async function secondBrowser(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const context = await browser.newContext({ viewport: testInfo.project.use.viewport, storageState: testInfo.project.use.storageState });
  return context.newPage();
}

async function resetAll(page: Page) {
  await page.goto("/actions");
  await page.getByRole("button", { name: "Reset demo data" }).click();
  await page.getByRole("button", { name: "Yes, reset all actions" }).click();
  await expect(page.getByText("Every action is back to its default.")).toBeVisible();
  await expect(summary(page)).toHaveText(`${PARCEL_COUNT} parcels · none edited`);
}

async function openEditor(page: Page, id: string) {
  await page.getByRole("button", { name: `Edit action for ${id}` }).click();
  await expect(editor(page, id)).toBeVisible();
}

test.beforeAll(async ({ browser }, testInfo) => {
  const page = await secondBrowser(browser, testInfo);
  await resetAll(page);
  await page.context().close();
});

test.afterAll(async ({ browser }, testInfo) => {
  const page = await secondBrowser(browser, testInfo);
  await resetAll(page);
  await page.context().close();
});

test("shows every parcel's default action and the shared-edits notice (Actions)", async ({ page }) => {
  await page.goto("/actions");
  await expect(page.getByText(BANNER)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Action tracker");

  const notice = page.getByRole("note").filter({ hasText: "Shared with everyone signed in." });
  await expect(notice).toContainText("Saved edits show who made them. This is a change log, not an official record.");
  await expect(notice).not.toContainText("not linked to any person");
  await expect(summary(page)).toHaveText(`${PARCEL_COUNT} parcels · none edited`);

  // Every parcel in the data, in the order the database lists them: by parcel ID.
  await expect(table(page).locator("tbody th")).toHaveText([...PARCEL_IDS_BY_ID]);
  await expect(cells(page, "DL-SEL-001")).toHaveText([...SEL_DEFAULT, "Edit"]);
  await expect(cells(page, "DL-PNG-006").nth(0)).toHaveText("Further review");

  // Only the four simulated statuses, never "approved".
  await openEditor(page, "DL-SEL-001");
  await expect(page.getByLabel("Approval status (simulated)").locator("option")).toHaveText([
    "Not started",
    "In consultation",
    "Pending approval",
    "On hold",
  ]);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});

test("an edit shows at once, survives a reload and is visible from a second browser", async ({ page, browser }, testInfo) => {
  await page.goto("/actions");
  await openEditor(page, "DL-SEL-001");
  // Keyboard: the editor opens with focus on its first field.
  await expect(page.getByLabel("Responsible agency")).toBeFocused();

  const form = editor(page, "DL-SEL-001");
  await form.getByLabel("Responsible agency").fill("JKPTG");
  await form.getByLabel("Approval status (simulated)").selectOption({ label: "In consultation" });
  await form.getByLabel("Due date (optional)").fill("2027-01-15");
  await form.getByLabel("Next action").fill("  Prepare joint site validation note with KPM  ");
  await form.getByLabel("Review trigger").fill("Funding not confirmed by 31 Mar 2027");
  await form.getByRole("button", { name: "Save" }).click();

  const saved = [
    "Repurpose",
    "JKPTG",
    "Prepare joint site validation note with KPM",
    "In consultation",
    "15 Jan 2027",
    "Funding not confirmed by 31 Mar 2027",
    "Edit",
  ];
  await expect(page.getByText("Saved the action for DL-SEL-001.")).toBeVisible();
  await expect(editor(page, "DL-SEL-001")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit action for DL-SEL-001" })).toBeFocused();
  await expect(cells(page, "DL-SEL-001")).toHaveText(saved);
  await expect(row(page, "DL-SEL-001")).toContainText("Edited");
  await expect(summary(page)).toHaveText(`${PARCEL_COUNT} parcels · 1 edited`);
  // The change log names the editor (ticket 22): the test user from auth.setup.ts.
  await expect(page.getByTestId("last-change-DL-SEL-001")).toHaveText(/^Last changed by E2E User, \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  await expect(page.getByTestId("last-change-DL-WPK-002")).toHaveCount(0);

  await page.reload();
  await expect(cells(page, "DL-SEL-001")).toHaveText(saved);
  await expect(row(page, "DL-SEL-001")).toContainText("Edited");
  await expect(page.getByTestId("last-change-DL-SEL-001")).toContainText("Last changed by E2E User");

  const other = await secondBrowser(browser, testInfo);
  await other.goto("/actions");
  await expect(cells(other, "DL-SEL-001")).toHaveText(saved);
  await expect(summary(other)).toHaveText(`${PARCEL_COUNT} parcels · 1 edited`);
  await other.context().close();
});

test("invalid input shows field errors and saves nothing", async ({ page }) => {
  await page.goto("/actions");
  const before = await cells(page, "DL-JHR-004").allInnerTexts();
  await openEditor(page, "DL-JHR-004");
  const form = editor(page, "DL-JHR-004");
  await form.getByLabel("Next action").fill("   ");
  await form.getByLabel("Review trigger").fill("x".repeat(501));
  await form.getByRole("button", { name: "Save" }).click();

  await expect(form.getByRole("alert")).toHaveText("Not saved. Fix the fields marked below.");
  await expect(form.getByText("Next action is required.")).toBeVisible();
  await expect(form.getByText("Review trigger must be 500 characters or fewer (it has 501).")).toBeVisible();
  await expect(form.getByLabel("Next action")).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByLabel("Next action")).toBeFocused();
  // Nothing was shown as saved: the row keeps its stored values.
  await expect(cells(page, "DL-JHR-004")).toHaveText([...before.slice(0, 6), "Editing"]);

  // Cancel closes the editor and returns focus to its Edit button.
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(editor(page, "DL-JHR-004")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit action for DL-JHR-004" })).toBeFocused();

  await page.reload();
  await expect(cells(page, "DL-JHR-004")).toHaveText(before);
  await expect(row(page, "DL-JHR-004")).not.toContainText("Edited");
});

test("a failed save rolls back with a message", async ({ page }) => {
  await page.goto("/actions");
  const before = await cells(page, "DL-PRK-005").allInnerTexts();
  await openEditor(page, "DL-PRK-005");
  const form = editor(page, "DL-PRK-005");
  await form.getByLabel("Next action").fill("This edit never reaches the server");

  // Drop the Server Action request, as a lost connection would.
  await page.route("**/actions", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "Not saved. The edit could not be saved. Check your connection and try again.",
  );
  await expect(cells(page, "DL-PRK-005").nth(2)).toHaveText(before[2]!);
  await page.unroute("**/actions");

  await page.reload();
  await expect(cells(page, "DL-PRK-005")).toHaveText(before);
});

test("a stale edit is rejected with the conflict message", async ({ page, browser }, testInfo) => {
  await page.goto("/actions");
  await openEditor(page, "DL-KDH-003");

  // Someone else saves the same row first.
  const other = await secondBrowser(browser, testInfo);
  await other.goto("/actions");
  await openEditor(other, "DL-KDH-003");
  await editor(other, "DL-KDH-003").getByLabel("Next action").fill("Saved first, in the other browser");
  await editor(other, "DL-KDH-003").getByRole("button", { name: "Save" }).click();
  await expect(other.getByText("Saved the action for DL-KDH-003.")).toBeVisible();
  await other.context().close();

  const form = editor(page, "DL-KDH-003");
  await form.getByLabel("Next action").fill("Saved second, from a stale page");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toHaveText(`Not saved. ${CONFLICT}`);

  await page.reload();
  await expect(cells(page, "DL-KDH-003").nth(2)).toHaveText("Saved first, in the other browser");
});

test("reset asks for confirmation, then restores every default", async ({ page }) => {
  await page.goto("/actions");
  await expect(summary(page)).toHaveText(`${PARCEL_COUNT} parcels · 2 edited`);

  await page.getByRole("button", { name: "Reset demo data" }).click();
  const confirm = page.getByRole("group", { name: /Reset every action to its default\?/ });
  await expect(confirm).toContainText("for everyone using the demo");
  await expect(page.getByRole("button", { name: "Yes, reset all actions" })).toBeFocused();

  // Declining changes nothing.
  await confirm.getByRole("button", { name: "Keep the edits" }).click();
  await expect(confirm).toHaveCount(0);
  await page.reload();
  await expect(summary(page)).toHaveText(`${PARCEL_COUNT} parcels · 2 edited`);

  await page.getByRole("button", { name: "Reset demo data" }).click();
  await page.getByRole("button", { name: "Yes, reset all actions" }).click();
  await expect(page.getByText("Every action is back to its default.")).toBeVisible();
  await expect(summary(page)).toHaveText(`${PARCEL_COUNT} parcels · none edited`);
  await expect(cells(page, "DL-SEL-001")).toHaveText([...SEL_DEFAULT, "Edit"]);
  await expect(cells(page, "DL-KDH-003").nth(2)).toHaveText("Obtain a flood resilience assessment");
  await expect(table(page)).not.toContainText("Edited");

  await page.reload();
  await expect(summary(page)).toHaveText(`${PARCEL_COUNT} parcels · none edited`);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});
