import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Adding, archiving and restoring parcels (ticket 39; ARCHITECTURE.md §10.7,
// D27). Runs at 1280 px and then 360 px, signed in as the test admin, after
// every other journey (playwright.config.ts): an added or archived parcel
// changes the parcel counts other journeys check. Each width adds its own
// parcel in its own state, and the parcels this file adds are removed again,
// with the owner role, before and after.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

/** The state each width adds its parcel in. */
function stateFor(): string {
  return test.info().project.name.endsWith("360") ? "Kedah" : "Perlis";
}

/**
 * Removes every parcel added in the app, with its history, so each run starts
 * the same way and leaves nothing behind. Only this file adds parcels. The
 * app itself can only archive one: the owner role deletes.
 */
async function removeAddedParcels(): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query(
      "DELETE FROM change_log WHERE entity = 'parcel' AND entity_id IN (SELECT id FROM parcels WHERE created_by IS NOT NULL)",
    );
    await client.query("DELETE FROM parcels WHERE created_by IS NOT NULL");
    await client.query("COMMIT");
  });
}

test.describe.configure({ mode: "serial" });

test.beforeAll(removeAddedParcels);
test.afterAll(removeAddedParcels);

async function expectNoAxeIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
  await expect(page.locator("h1")).toHaveCount(1);
}

const textbox = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const combobox = (page: Page, name: string) => page.getByRole("combobox", { name, exact: true });

test("an administrator adds a parcel, archives it, restores it and archives it again", async ({ page }) => {
  const state = stateFor();

  // Administration → Parcels → Add parcel. At 360 px the sidebar is behind the menu button.
  await page.goto("/admin/parcels");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Parcels");
  await expect(page.getByRole("link", { name: "Active", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Add parcel" }).click();
  await expect(page).toHaveURL("/admin/parcels/new");
  const add = page.getByRole("button", { name: "Add parcel" });
  await hydrated(add);

  // A bad area: its error beside the field, focus on it, and nothing added.
  await combobox(page, "State or federal territory").selectOption(state);
  await textbox(page, "District").fill("Test district (synthetic)");
  await combobox(page, "Ministry").selectOption("KKR");
  await combobox(page, "Utilisation").selectOption("idle");
  await textbox(page, "Area (ha)").fill("0");
  await add.click();
  await expect(page.getByText("Must be greater than 0.")).toBeVisible();
  await expect(textbox(page, "Area (ha)")).toHaveAttribute("aria-invalid", "true");
  await expect(textbox(page, "Area (ha)")).toBeFocused();
  await expect(page.getByTestId("add-notice")).toContainText("Nothing was added.");
  await expect(textbox(page, "District")).toHaveValue("Test district (synthetic)");
  await expectNoAxeIssues(page);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);

  // Fixed: the parcel is added and its edit page opens on Options and evidence.
  await textbox(page, "Area (ha)").fill("2.5");
  await add.click();
  await expect(page).toHaveURL(/\/admin\/parcels\/DL-[A-Z]{3}-\d{3}\/edit\?tab=options&added=1$/);
  const id = /\/admin\/parcels\/(DL-[A-Z]{3}-\d{3})\//.exec(page.url())![1]!;
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Edit parcel · ${id}`);
  await expect(page.getByTestId("added-notice")).toBeVisible();
  await expect(page.getByTestId("history-entry")).toHaveCount(1);
  await expect(page.getByTestId("history-entry").first()).toContainText("Added");
  await expect(page.getByRole("button", { name: /^Undo the latest change/ })).toHaveCount(0);
  await expect(page.getByTestId("revert-unavailable")).toContainText("added in the app");

  // Everyone sees it: its decision matrix, and the land register.
  await page.goto(`/assessment/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(id);
  await page.goto(`/land?parcel=${id}`);
  await expect(page.getByRole("complementary", { name: new RegExp(`^${id}`) })).toContainText("Test district (synthetic)");

  // Archive it, after confirming: the Archived view opens and says so.
  await page.goto(`/admin/parcels/${id}/edit`);
  const archive = page.getByRole("button", { name: "Archive parcel" });
  await hydrated(archive);
  await archive.click();
  await expect(page.getByTestId("archive-question")).toContainText(`Archive ${id}?`);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  await page.getByRole("button", { name: "Confirm archive" }).click();
  await expect(page).toHaveURL(`/admin/parcels?show=archived&archived=${id}`);
  await expect(page.getByTestId("archived-notice")).toBeVisible();
  await expect(page.getByRole("link", { name: "Archived", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("parcel-list-row").filter({ hasText: id })).toHaveCount(1);
  await expectNoAxeIssues(page);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);

  // Gone from every screen.
  expect((await page.goto(`/assessment/${id}`))?.status()).toBe(404);
  expect((await page.goto(`/admin/parcels/${id}/edit`))?.status()).toBe(404);
  await page.goto(`/land?parcel=${id}`);
  await expect(page.getByRole("complementary", { name: new RegExp(`^${id}`) })).toHaveCount(0);

  // Restore it: announced, focused, and back on its decision matrix.
  await page.goto("/admin/parcels?show=archived");
  const restore = page.getByRole("button", { name: `Restore ${id}` });
  await hydrated(restore);
  await restore.click();
  await expect(page.getByTestId("parcel-list-notice")).toContainText(`Restored ${id}.`);
  await expect(page.getByTestId("parcel-list-notice")).toBeFocused();
  await expect(page.getByRole("button", { name: `Restore ${id}` })).toHaveCount(0);
  await page.goto(`/assessment/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(id);

  // Its history has the add, the archive and the restore, none with Undo; archive it again.
  await page.goto(`/admin/parcels/${id}/edit`);
  await expect(page.getByTestId("history-entry")).toHaveCount(3);
  await expect(page.getByTestId("history-entry").first()).toContainText("Restored");
  await expect(page.getByRole("button", { name: /^Undo the latest change/ })).toHaveCount(0);
  await hydrated(page.getByRole("button", { name: "Archive parcel" }));
  await page.getByRole("button", { name: "Archive parcel" }).click();
  await page.getByRole("button", { name: "Confirm archive" }).click();
  await expect(page).toHaveURL(`/admin/parcels?show=archived&archived=${id}`);
});

test("the Active list passes the accessibility check, links each parcel to its edit page, and has no banned word", async ({ page }) => {
  await page.goto("/admin/parcels");
  await expect(page.getByRole("link", { name: "Edit DL-SEL-001" })).toHaveAttribute("href", "/admin/parcels/DL-SEL-001/edit");
  await expectNoAxeIssues(page);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  await expect(page.getByText("Synthetic demonstration data — not for official decisions.")).toBeVisible();
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("there is no Parcels link, and the parcel list and Add form are not found", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Parcels", exact: true })).toHaveCount(0);
    expect((await page.goto("/admin/parcels"))?.status()).toBe(404);
    expect((await page.goto("/admin/parcels?show=archived"))?.status()).toBe(404);
    expect((await page.goto("/admin/parcels/new"))?.status()).toBe(404);
    await expect(page.getByRole("button", { name: "Add parcel" })).toHaveCount(0);
  });
});
