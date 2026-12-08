import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { PARCELS } from "./fixture";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";
import { mainNav } from "./support/nav";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// The Recent changes page (ticket 41; ARCHITECTURE.md §10.7). Runs at 1280 px
// and 360 px, signed in as the test admin (playwright.config.ts). Each width
// edits its own synthetic parcel, which no other journey test uses, and adds
// tracker log entries for that parcel only (it has no saved tracker row, so
// the tracker shows nothing of them). Both are removed before and after.
//
// Other journeys write changes at the same time, so the checks look for this
// width's own entries rather than assume what else the log holds.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

/** The parcel each width edits. Neither is used by any other journey test. */
function parcelFor(): string {
  return test.info().project.name.endsWith("360") ? "DL-PRK-039" : "DL-PLS-032";
}

/** The rows or cards this width shows: the table from 640 px, the cards below. */
function entries(page: Page) {
  return test.info().project.name.endsWith("360") ? page.getByTestId("change-card") : page.getByTestId("change-row");
}

/** Puts the parcel back as seeded, with no history, and removes this width's tracker log entries. */
async function reset(id: string): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [id]);
    await client.query("DELETE FROM action_history WHERE parcel_id = $1", [id]);
    await client.query(
      `UPDATE parcels p
          SET title_status = o.data ->> 'titleStatus', version = 0, updated_at = NULL, updated_by = NULL
         FROM parcel_originals o
        WHERE o.parcel_id = p.id AND p.id = $1`,
      [id],
    );
    await client.query("COMMIT");
  });
}

/** Adds `count` tracker log entries for the parcel, by the test admin, so the Action tracker kind has more than a page. */
async function addTrackerEntries(id: string, count: number): Promise<void> {
  await withOwner((client) =>
    client.query(
      `INSERT INTO action_history (parcel_id, event, before, after, changed_by)
       SELECT $1, 'update', NULL, jsonb_build_object('parcelId', $1::text, 'approvalStatus', 'not_started', 'dueDate', NULL),
              (SELECT id FROM users WHERE email = 'e2e-admin@example.test')
         FROM generate_series(1, $2::int)`,
      [id, count],
    ),
  );
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`,
  );
  expect(summary, summary.join("\n")).toEqual([]);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await reset(parcelFor());
});

test.afterAll(async () => {
  await reset(parcelFor());
});

test("an edit appears as the newest entry for its parcel, with the admin's name, and links to the parcel", async ({ page }) => {
  const id = parcelFor();
  const seeded = PARCELS.find((p) => p.id === id)!.titleStatus;
  const changed = "Registered, survey pending (synthetic)";

  // Administration → Recent changes opens the page.
  await page.goto("/");
  await (await mainNav(page)).getByRole("link", { name: "Recent changes" }).click();
  await expect(page).toHaveURL("/admin/changes");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Recent changes");

  // Edit the parcel's title status.
  await page.goto(`/admin/parcels/${id}/edit`);
  const save = page.getByRole("button", { name: "Save facts" });
  await hydrated(save);
  await page.getByRole("textbox", { name: "Title status", exact: true }).fill(changed);
  await save.click();
  await expect(page.getByTestId("edit-notice")).toContainText("Saved.");

  // The History links to the page; the edit is the newest entry for this parcel.
  await page.getByRole("link", { name: "See all recent changes" }).click();
  await expect(page).toHaveURL("/admin/changes");
  const mine = entries(page).filter({ has: page.getByRole("link", { name: id, exact: true }) });
  await expect(mine.first()).toContainText(`Title status: ${seeded ?? "Not recorded"} → ${changed}`);
  await expect(mine.first()).toContainText("E2E Admin");
  await expect(mine.first()).toContainText("Parcel");
  await expect(mine.first()).toContainText("Edit");
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  await expectNoAxeViolations(page);

  // Its link opens the parcel's edit page, where the edit is undone.
  await mine.first().getByRole("link", { name: id, exact: true }).click();
  await expect(page).toHaveURL(`/admin/parcels/${id}/edit`);
  const undo = page.getByRole("button", { name: /^Undo the latest change/ });
  await hydrated(undo);
  await undo.click();
  await expect(page.getByTestId("edit-notice")).toContainText("Undone.");
  await expect(page.getByRole("textbox", { name: "Title status", exact: true })).toHaveValue(seeded ?? "");

  // The undo is now the newest entry for the parcel.
  await page.goto(`/admin/changes?kind=parcel`);
  await expect(mine.first()).toContainText("Undo");
});

test("the Kind filter is kept in the URL, and the pages keep it", async ({ page }) => {
  const id = parcelFor();
  await addTrackerEntries(id, 55);

  await page.goto("/admin/changes");
  await page.getByLabel("Kind").selectOption({ label: "Action tracker" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/[?&]kind=action(&|$)/);
  await expect(entries(page)).toHaveCount(50);
  for (const kind of await entries(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")))) {
    expect(kind).toBe("action");
  }
  await expect(page.getByTestId("changes-count")).toContainText("match these filters");
  await expectNoAxeViolations(page);

  // Reloading keeps the filter.
  await page.reload();
  await expect(page.getByLabel("Kind")).toHaveValue("action");

  // Next and Previous keep it.
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/[?&]kind=action&.*page=2|[?&]page=2.*kind=action/);
  await expect(page.getByLabel("Kind")).toHaveValue("action");
  await expect(page.getByTestId("changes-count")).toContainText("Showing 51–");
  await page.getByRole("link", { name: "Previous page" }).click();
  await expect(page).toHaveURL("/admin/changes?kind=action");

  // A person filter narrows it further, and Clear filters removes them all.
  await page.getByLabel("Person").selectOption({ label: "E2E Admin" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/kind=action/);
  await expect(page).toHaveURL(/by=[0-9a-f-]{36}/);
  await page.getByRole("link", { name: "Clear filters" }).first().click();
  await expect(page).toHaveURL("/admin/changes");
  await expect(page.getByLabel("Kind")).toHaveValue("");
});

test("a filter in the address that is not understood is ignored, and the page says so", async ({ page }) => {
  await page.goto("/admin/changes?from=yesterday&kind=action");
  await expect(page.getByTestId("ignored-filters")).toContainText("From");
  await expect(page.getByLabel("Kind")).toHaveValue("action");

  // No match: the empty state offers to clear the filters.
  await page.goto("/admin/changes?from=2000-01-01&to=2000-01-01");
  await expect(page.getByRole("heading", { name: "No change matches" })).toBeVisible();
  await expectNoAxeViolations(page);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("there is no Recent changes link, and the page is not found", async ({ page }) => {
    await page.goto("/");
    const nav = await mainNav(page);
    await expect(nav.getByRole("link", { name: "Action tracker" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Recent changes" })).toHaveCount(0);
    expect((await page.goto("/admin/changes"))?.status()).toBe(404);
    expect((await page.goto("/admin/changes?kind=action"))?.status()).toBe(404);
  });
});
