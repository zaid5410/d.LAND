import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { BANNER_LEARNING_NOTE, BANNER_TEXT } from "@/components/layout/synthetic-banner";
import { SITE_TEXT } from "@/lib/config/site-text";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";
import { seedFigureRows } from "@/lib/figures";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";
import { mainNav } from "./support/nav";

// Editing the figures, banner and method wording, with wording checks
// (ticket 40; ARCHITECTURE.md §10.8, D28). Runs at 1280 px and 360 px, signed
// in as the test admin, one width after the other and after every other
// journey (playwright.config.ts): the banner is on every page and the Kuala
// Lumpur figure's areas show in the register, so other journeys must not see
// an edit. Every edit is undone in the app, and the content is put back as
// seeded with the owner role before and after.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];
const KPM_LOTS = ["DL-WPK-043", "DL-WPK-044", "DL-WPK-045", "DL-WPK-046"];

/**
 * Puts the content back as seeded, with no content history: every text at
 * its default, the figures as the code constants hold them, and the Kuala
 * Lumpur KPM lots at their original areas. Uses the owner role, like the
 * account set-up; the app's own Undo is tested below.
 */
async function reset(): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity IN ('figure', 'site_text')");
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = ANY($1)", [KPM_LOTS]);
    await client.query("DELETE FROM site_text");
    for (const figure of ["kl_idle_figure", "ptp_idle_figure"] as const) {
      for (const row of seedFigureRows(figure)) {
        await client.query("UPDATE learning_figure_rows SET area = $3, version = 0 WHERE figure = $1 AND key = $2", [
          figure,
          row.key,
          row.area,
        ]);
      }
    }
    await client.query(
      `UPDATE parcels p SET area_ha = (o.data ->> 'areaHa')::numeric, version = 0, updated_at = NULL, updated_by = NULL
         FROM parcel_originals o WHERE o.parcel_id = p.id AND p.id = ANY($1)`,
      [KPM_LOTS],
    );
    await client.query("COMMIT");
  });
}

const notice = (page: Page) => page.getByTestId("content-notice");
const history = (page: Page) => page.getByTestId("history-entry");
const banner = (page: Page) => page.getByRole("note", { name: "Data notice" });

async function openForm(page: Page, key: string, title: string, button: string) {
  await page.goto(`/admin/content/${key}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Edit · ${title}`);
  const save = page.getByRole("button", { name: button });
  await hydrated(save);
  return save;
}

async function expectNoBannedWords(page: Page) {
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(BANNED);
}

test.describe("as an administrator", () => {
  // The tests share the content, so they run one after another.
  test.describe.configure({ mode: "serial" });

  test.beforeAll(reset);
  test.afterAll(reset);

  test("Administration → Content lists the five texts and the two figures", async ({ page }) => {
    await page.goto("/");
    const nav = await mainNav(page);
    await nav.getByRole("link", { name: "Content", exact: true }).click();
    await expect(page).toHaveURL("/admin/content");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Content");
    const rows = page.getByTestId("content-row");
    await expect(rows).toHaveCount(7);
    for (const label of [...Object.values(SITE_TEXT).map((t) => t.label), "Kuala Lumpur idle-land figure", "PTP idle-land figure"]) {
      await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    await expectNoBannedWords(page);
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });

  test("the banner's second sentence is checked, saved, shown on every page, and undone", async ({ page }) => {
    const save = await openForm(page, "banner.learning", SITE_TEXT["banner.learning"].label, "Save text");
    const field = page.getByLabel("Text", { exact: true });
    await expect(field).toHaveValue(BANNER_LEARNING_NOTE);

    // A banned word is refused, with its reason beside the field, and nothing is saved.
    await field.fill("The idle-land figures show savings, for learning only.");
    await save.click();
    await expect(page.getByTestId("content-error")).toContainText("Remove “savings”");
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);

    // So is a sentence that no longer says it is for learning only.
    await field.fill("The idle-land figures are illustrative.");
    await save.click();
    await expect(page.getByTestId("content-error")).toContainText("for learning only");
    await expect(banner(page)).toContainText(BANNER_LEARNING_NOTE);
    await expect(history(page)).toHaveCount(0);

    // A valid sentence is saved and shown on every page, after the fixed first sentence.
    const edited = "The idle-land figures and the estimated lots are for learning only, not for official use.";
    await field.fill(edited);
    await save.click();
    await expect(notice(page)).toContainText("Saved.");
    await expect(notice(page)).toBeFocused();
    await expect(history(page)).toHaveCount(1);
    await expect(page.getByTestId("content-version")).toHaveText("1");
    for (const path of ["/admin/content/banner.learning", "/", "/land", "/method"]) {
      await page.goto(path);
      await expect(banner(page)).toContainText(BANNER_TEXT);
      await expect(page.getByTestId("banner-learning")).toHaveText(edited);
    }

    // Undo puts the original back.
    await openForm(page, "banner.learning", SITE_TEXT["banner.learning"].label, "Save text");
    await page.getByRole("button", { name: /^Undo the latest change/ }).click();
    await expect(notice(page)).toContainText("Undone.");
    await expect(page.getByTestId("banner-learning")).toHaveText(BANNER_LEARNING_NOTE);
    await expect(history(page)).toHaveCount(2);
    await expectNoBannedWords(page);
  });

  test("a Method point is changed, and the scoring is not editable anywhere", async ({ page }) => {
    const save = await openForm(page, "method.limits", SITE_TEXT["method.limits"].label, "Save text");
    const field = page.getByLabel("Text", { exact: true });
    await field.fill(`${SITE_TEXT["method.limits"].defaultValue}\nEvery change in the app is kept in a history.`);
    await save.click();
    await expect(notice(page)).toContainText("Saved.");

    await page.goto("/method");
    const limits = page.getByRole("region", { name: "Human oversight and limits" });
    await expect(limits.getByRole("listitem")).toHaveCount(6);
    await expect(limits).toContainText("Every change in the app is kept in a history.");

    // Nothing on the content pages edits the weights, gates or bands.
    await page.goto("/admin/content");
    await expect(page.getByTestId("content-list")).not.toContainText(/weight|gate|band/i);
    expect((await page.goto("/admin/content/scoring.weights"))?.status()).toBe(404);

    await openForm(page, "method.limits", SITE_TEXT["method.limits"].label, "Save text");
    await page.getByRole("button", { name: /^Undo the latest change/ }).click();
    await expect(notice(page)).toContainText("Undone.");
    await page.goto("/method");
    await expect(page.getByRole("region", { name: "Human oversight and limits" }).getByRole("listitem")).toHaveCount(5);
  });

  test("a Kuala Lumpur figure row's area changes the card and that ministry's estimated lots, and Undo restores both", async ({ page }) => {
    await page.goto("/states");
    await expect(page.getByTestId("kl-figure-totals")).toContainText("11 lots · 41.65 ha");

    const save = await openForm(page, "kl_idle_figure", "Kuala Lumpur idle-land figure", "Save figure");
    await expect(page.getByTestId("lots-KPM")).toHaveText("4");
    const kpm = page.getByLabel("Area of KPM — Ministry of Education, in m²");
    await expect(kpm).toHaveValue("90194");

    // A bad area is refused beside its field, and nothing is saved.
    await kpm.fill("1.234");
    await save.click();
    await expect(page.locator("#area-KPM-error")).toHaveText("Use at most 2 decimal places, as the source figure does.");
    await expect(kpm).toBeFocused();
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);

    await kpm.fill("100,000");
    await save.click();
    await expect(notice(page)).toContainText("Saved.");
    await expect(history(page).first()).toContainText("Area KPM: 90,194 → 100,000 m²");

    await page.goto("/states");
    await expect(page.getByTestId("kl-figure-totals")).toContainText("11 lots · 42.63 ha");
    await page.goto(`/assessment/${KPM_LOTS[0]}`);
    await expect(page.getByText(/· 2\.5 ha ·/).first()).toBeVisible();

    await openForm(page, "kl_idle_figure", "Kuala Lumpur idle-land figure", "Save figure");
    await page.getByRole("button", { name: /^Undo the latest change/ }).click();
    await expect(notice(page)).toContainText("Undone.");
    await expect(kpm).toHaveValue("90194");
    await page.goto("/states");
    await expect(page.getByTestId("kl-figure-totals")).toContainText("11 lots · 41.65 ha");
    await page.goto(`/assessment/${KPM_LOTS[0]}`);
    await expect(page.getByText(/· 2\.3 ha ·/).first()).toBeVisible();
    await expectNoBannedWords(page);
  });
});

test.describe("as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("there is no Content link, and the content pages are not found", async ({ page }) => {
    await page.goto("/");
    const nav = await mainNav(page);
    await expect(nav.getByRole("link", { name: "Content", exact: true })).toHaveCount(0);
    expect((await page.goto("/admin/content"))?.status()).toBe(404);
    expect((await page.goto("/admin/content/banner.learning"))?.status()).toBe(404);
    expect((await page.goto("/admin/content/kl_idle_figure"))?.status()).toBe(404);
  });
});
