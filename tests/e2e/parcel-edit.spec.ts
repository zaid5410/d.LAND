import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { PARCELS } from "./fixture";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Editing a parcel's facts (ticket 37; ARCHITECTURE.md §10.7, D27). Runs at
// 1280 px and 360 px, signed in as the test admin (playwright.config.ts).
// Each width edits its own synthetic parcel, which no other journey test
// uses, and leaves it back at its original facts.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];
const ESTIMATED_ID = "DL-WPK-041";

/** The parcel each width edits. Neither is used by any other journey test. */
function parcelFor(): string {
  return test.info().project.name.endsWith("360") ? "DL-LBN-031" : "DL-PJY-030";
}

function original(id: string) {
  return PARCELS.find((p) => p.id === id)!;
}

/**
 * Puts the parcel back as seeded, with no history, so each run starts the
 * same way and leaves nothing behind. Uses the owner role, like the account
 * set-up; the app's own Revert is tested below.
 */
async function reset(id: string): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [id]);
    await client.query(
      `UPDATE parcels p
          SET district = o.data ->> 'district', ministry = o.data ->> 'ministry',
              area_ha = (o.data ->> 'areaHa')::numeric, utilisation = o.data ->> 'utilisation',
              title_status = o.data ->> 'titleStatus',
              annual_holding_cost_myr = (o.data ->> 'annualHoldingCostMyr')::numeric,
              indicative_value_myr = (o.data ->> 'indicativeValueMyr')::numeric,
              lat = (o.data -> 'location' ->> 'lat')::numeric, lng = (o.data -> 'location' ->> 'lng')::numeric,
              version = 0, updated_at = NULL, updated_by = NULL
         FROM parcel_originals o
        WHERE o.parcel_id = p.id AND p.id = $1`,
      [id],
    );
    await client.query("COMMIT");
  });
}

// The tests at one width share one parcel, so they run one after another.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await reset(parcelFor());
});

test.afterAll(async () => {
  await reset(parcelFor());
});

async function openEditor(page: Page, id: string) {
  await page.goto(`/admin/parcels/${id}/edit`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Edit parcel · ${id}`);
  const save = page.getByRole("button", { name: "Save facts" });
  await hydrated(save);
  return save;
}

const notice = (page: Page) => page.getByTestId("edit-notice");
const history = (page: Page) => page.getByTestId("history-entry");

test("an administrator edits a parcel's title status, undoes it, and reverts to the original", async ({ page }) => {
  const id = parcelFor();
  const seeded = original(id).titleStatus!;
  const changed = "Registered, federal offices (synthetic)";

  // The decision matrix links to the editor, for administrators.
  await page.goto(`/assessment/${id}`);
  await page.getByRole("link", { name: "Edit parcel" }).click();
  await expect(page).toHaveURL(`/admin/parcels/${id}/edit`);
  const save = page.getByRole("button", { name: "Save facts" });
  await hydrated(save);
  await expect(page.getByRole("textbox", { name: "Title status", exact: true })).toHaveValue(seeded);
  await expect(page.getByTestId("revert-unavailable")).toBeVisible();

  // Save a change.
  await page.getByRole("textbox", { name: "Title status", exact: true }).fill(changed);
  await save.click();
  await expect(notice(page)).toContainText("Saved.");
  await expect(notice(page)).toBeFocused();
  await expect(page.getByTestId("parcel-version")).toHaveText("1");
  await expect(history(page)).toHaveCount(1);
  await expect(history(page).first()).toContainText(`Title status: ${seeded} → ${changed}`);
  await expect(history(page).first()).toContainText("Changed by E2E Admin");
  await expect(page.getByRole("textbox", { name: "Title status", exact: true })).toHaveValue(changed);

  // Everyone sees it: the land register's parcel details.
  await page.goto(`/land?parcel=${id}`);
  const panel = page.getByRole("complementary", { name: /^DL-/ });
  await expect(panel).toContainText(changed);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);

  // Undo the latest change.
  await openEditor(page, id);
  const undo = page.getByRole("button", { name: /^Undo the latest change/ });
  await hydrated(undo);
  await undo.click();
  await expect(notice(page)).toContainText("Undone.");
  await expect(page.getByRole("textbox", { name: "Title status", exact: true })).toHaveValue(seeded);
  await expect(history(page)).toHaveCount(2);
  await expect(history(page).first()).toContainText("Undo");
  // Only the latest entry has Undo.
  await expect(page.getByRole("button", { name: /^Undo the latest change/ })).toHaveCount(1);

  // Save again, then revert to the original, after confirming.
  await page.getByRole("textbox", { name: "District", exact: true }).fill("Changed district (synthetic)");
  await page.getByRole("button", { name: "Save facts" }).click();
  await expect(notice(page)).toContainText("Saved.");
  await page.getByRole("button", { name: "Revert to original" }).click();
  await page.getByRole("button", { name: "Confirm revert" }).click();
  await expect(notice(page)).toContainText("Reverted.");
  await expect(page.getByRole("textbox", { name: "District", exact: true })).toHaveValue(original(id).district);
  await expect(page.getByTestId("revert-unavailable")).toBeVisible();
  await expect(history(page).first()).toContainText("Reverted to original");

  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});

test("an invalid area shows its error beside the field, saves nothing, and passes the accessibility check", async ({ page }) => {
  const id = parcelFor();
  const save = await openEditor(page, id);
  const historyBefore = await history(page).count();

  await page.getByRole("textbox", { name: "Area (ha)", exact: true }).fill("0");
  await page.getByRole("textbox", { name: "Latitude (° N)", exact: true }).fill("3.14");
  await save.click();
  await expect(page.getByText("Must be greater than 0.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Area (ha)", exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("textbox", { name: "Area (ha)", exact: true })).toBeFocused();
  await expect(page.getByText(/Round to one decimal place/)).toBeVisible();
  await expect(notice(page)).toContainText("Nothing was saved.");
  await expect(page.getByRole("textbox", { name: "Area (ha)", exact: true })).toHaveValue("0");

  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
  await expect(page.locator("h1")).toHaveCount(1);

  await page.reload();
  await expect(page.getByRole("textbox", { name: "Area (ha)", exact: true })).toHaveValue(String(original(id).areaHa));
  await expect(history(page)).toHaveCount(historyBefore);
});

test("the edit page passes the accessibility check, and has no banned word", async ({ page }) => {
  await openEditor(page, parcelFor());
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  await expect(page.getByText("Synthetic demonstration data — not for official decisions.")).toBeVisible();
});

test("an estimated lot's edit page shows no Facts form", async ({ page }) => {
  // An estimated lot opens on Options and evidence (ticket 38); its Facts tab is locked.
  await page.goto(`/admin/parcels/${ESTIMATED_ID}/edit?tab=facts`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Edit parcel · ${ESTIMATED_ID}`);
  await expect(page.getByTestId("facts-locked")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save facts" })).toHaveCount(0);
  await expect(page.getByText("Estimated, for learning only")).toBeVisible();
});

test("an unknown parcel's edit page is not found", async ({ page }) => {
  const response = await page.goto("/admin/parcels/DL-XXX-999/edit");
  expect(response?.status()).toBe(404);
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("there is no Edit link, and the edit page is not found", async ({ page }) => {
    const id = parcelFor();
    await page.goto(`/assessment/${id}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(id);
    await expect(page.getByRole("link", { name: "Edit parcel" })).toHaveCount(0);
    const response = await page.goto(`/admin/parcels/${id}/edit`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("button", { name: "Save facts" })).toHaveCount(0);
  });
});
