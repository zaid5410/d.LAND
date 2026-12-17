import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// The land record from the mock MyLAND source (ticket 44; ARCHITECTURE.md
// §10.10, D30). Runs at 1280 px and 360 px, signed in as the test admin, and
// for one test as the test user. Each width links its own parcel, which no
// other journey uses, and leaves it back as seeded. Read-only checks use
// seeded parcels that no other journey uses either.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

/** The parcel each width links, the record it links to, and how they differ. */
function target() {
  return test.info().project.name.endsWith("360")
    ? { id: "DL-SEL-038", ref: "MOCK-SEL-40299", areaHa: 8.8, difference: "Area differs: 8.80 ha here, 8.75 ha in the land record." }
    : { id: "DL-NSN-026", ref: "MOCK-NSN-20626", areaHa: 11.3, difference: "Area differs: 11.30 ha here, 11.25 ha in the land record." };
}
/** Seeded with a reference the mock source does not hold. */
const NOT_FOUND = { id: "DL-TRG-024", ref: "MOCK-TRG-00099" };
/** Seeded with a record whose district and title differ. */
const DIFFERING = { id: "DL-KDH-023", ref: "MOCK-KDH-12023" };

/** Puts the parcel's reference back as seeded (none), with no history. */
async function reset(id: string): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [id]);
    await client.query(
      `UPDATE parcels p SET land_record_ref = o.data ->> 'landRecordRef', version = 0, updated_at = NULL, updated_by = NULL
         FROM parcel_originals o WHERE o.parcel_id = p.id AND p.id = $1`,
      [id],
    );
    await client.query("COMMIT");
  });
}

async function storedArea(id: string): Promise<number> {
  return withOwner(async (client) => {
    const { rows } = await client.query<{ area: number }>("SELECT area_ha::float8 AS area FROM parcels WHERE id = $1", [id]);
    return rows[0]!.area;
  });
}

const refField = (page: Page) => page.getByRole("textbox", { name: "Land record reference" });
const panel = (page: Page) => page.getByTestId("land-record");

async function openFacts(page: Page, id: string) {
  await page.goto(`/admin/parcels/${id}/edit`);
  const save = page.getByRole("button", { name: "Save facts" });
  await hydrated(save);
  return save;
}

test.describe("signed in as the test admin", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(async () => reset(target().id));
  test.afterAll(async () => reset(target().id));

  test("links a parcel to its land record on the Facts tab, sees the differences named, and clears it", async ({ page }) => {
    const { id, ref, areaHa, difference } = target();

    // Before: no reference.
    await page.goto(`/assessment/${id}`);
    await expect(panel(page).getByRole("heading", { name: "Land record (mock MyLAND)" })).toBeVisible();
    await expect(panel(page).getByTestId("land-record-message")).toContainText("No land record reference is set for this parcel.");

    // Another state's code is refused beside the field.
    let save = await openFacts(page, id);
    await refField(page).fill("MOCK-PRK-00001");
    await save.click();
    await expect(page.locator("#fact-landRecordRef-error")).toContainText("Use this parcel's own state code");
    await expect(refField(page)).toBeFocused();

    // Set it, typed in lower case: stored upper case and logged.
    await refField(page).fill(ref.toLowerCase());
    await save.click();
    await expect(page.getByTestId("edit-notice")).toContainText("Saved.");
    await expect(refField(page)).toHaveValue(ref);
    await expect(page.getByTestId("history-entry").first()).toContainText(`Land record reference: None → ${ref}`);

    // The assessment page shows the record beside the parcel's facts, with the difference named.
    await page.goto(`/assessment/${id}`);
    await expect(panel(page).getByTestId("land-record-ref")).toHaveText(ref);
    await expect(panel(page).getByTestId("land-record-differences")).toContainText(difference);
    await expect(panel(page).getByRole("table")).toContainText("Differs");
    await expect(panel(page).getByRole("link", { name: "Edit parcel facts" })).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(BANNED);
    // Nothing was copied into the parcel.
    expect(await storedArea(id)).toBe(areaHa);

    // Clear it: the panel says there is none.
    save = await openFacts(page, id);
    await refField(page).fill("");
    await save.click();
    await expect(page.getByTestId("edit-notice")).toContainText("Saved.");
    await expect(page.getByTestId("history-entry").first()).toContainText(`Land record reference: ${ref} → None`);
    await page.goto(`/assessment/${id}`);
    await expect(panel(page).getByTestId("land-record-message")).toContainText("No land record reference is set for this parcel.");
  });

  test("a seeded reference the mock source does not hold shows not found", async ({ page }) => {
    await page.goto(`/assessment/${NOT_FOUND.id}`);
    await expect(panel(page).getByTestId("land-record-message")).toContainText(
      `The mock source holds no land record with the reference ${NOT_FOUND.ref}.`,
    );
  });
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("sees the land record and its differences, with no edit link, and the page passes the accessibility check", async ({ page }) => {
    await page.goto(`/assessment/${DIFFERING.id}`);
    await expect(panel(page).getByTestId("land-record-ref")).toHaveText(DIFFERING.ref);
    await expect(panel(page).getByTestId("land-record-differences")).toContainText("2 differences from the land record:");
    await expect(panel(page).getByTestId("land-record-differences")).toContainText(
      "District differs: “Kubang Pasu” here, “Kota Setar” in the land record.",
    );
    await expect(panel(page).getByRole("link", { name: "Edit parcel facts" })).toHaveCount(0);
    await expect(panel(page).getByRole("region", { name: `Parcel facts and land record ${DIFFERING.ref}` })).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(BANNED);

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
});
