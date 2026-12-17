import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
// The one banned-word list (ARCHITECTURE.md §11).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";
import { SAMPLE_CONFIRMATION } from "@/lib/documents";
import { insertTable, TABLES, toRows } from "@/lib/parcel-rows";
import { PARCELS } from "./fixture";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";

// Land reports (ticket 43; ARCHITECTURE.md §10.9, D29). Runs at 1280 px and
// 360 px, signed in as the test admin (playwright.config.ts). Each width uses
// its own synthetic parcel, which no other journey test uses: it uploads a
// sample document, submits a report that moves one option from Verification
// required to Eligible, and undoes it. A submitted report moves the parcel's
// outcome, so these projects run after the journeys that count outcomes, one
// width after the other. Before and after, the parcel is put back as seeded
// with the owner role, and its documents and reports are removed.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

/** A valid 1×1 PNG, built here: no sample document is ever committed. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const narrow = () => test.info().project.name.endsWith("360");
/**
 * Each width's parcel, its first option, and a criterion that option has as
 * Unknown, whose Pass makes the option Eligible at Gate 1.
 */
const target = () =>
  narrow()
    ? { parcel: "DL-SWK-020", option: "DL-SWK-020-retain", criterion: "Ownership" }
    : { parcel: "DL-LBN-016", option: "DL-LBN-016-retain", criterion: "Rights and encroachment" };
const titleFor = () => `Site visit photo (sample, ${test.info().project.name})`;
/** A date that is always in the past. */
const INSPECTED = "2026-12-01";

/** Puts the parcel back as seeded, with no history, documents or reports. */
async function reset(id: string): Promise<void> {
  const seeded = structuredClone(PARCELS.find((p) => p.id === id)!);
  await withOwner(async (client) => {
    await client.query("BEGIN");
    // Land reports go with their change log entries (ON DELETE CASCADE).
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [id]);
    await client.query("DELETE FROM change_log WHERE entity = 'document' AND after ->> 'parcelId' = $1", [id]);
    await client.query("UPDATE parcels SET version = 0, updated_at = NULL, updated_by = NULL WHERE id = $1", [id]);
    await client.query("DELETE FROM evidence WHERE parcel_id = $1", [id]);
    await client.query("DELETE FROM options WHERE parcel_id = $1", [id]);
    await client.query("DELETE FROM documents WHERE parcel_id = $1", [id]);
    const rows = toRows([seeded]);
    for (const { table, columns } of TABLES) if (table !== "parcels") await insertTable(client, table, columns, rows[table]);
    await client.query("COMMIT");
  });
}

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
}

const submitButton = (page: Page) => page.getByRole("button", { name: "Submit land report" });
/** The preview shown at this width: beside the form at 1280 px, above Submit at 360 px. */
const preview = (page: Page) => page.getByTestId("outcome-preview").filter({ visible: true });
const finding = (page: Page, criterion: string) => page.getByRole("group", { name: criterion, exact: true });

async function openReport(page: Page) {
  await page.goto(`/admin/parcels/${target().parcel}/report`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Land report · ${target().parcel}`);
  await hydrated(submitButton(page));
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await reset(target().parcel);
});

test.afterAll(async () => {
  await reset(target().parcel);
});

test.describe("as an administrator", () => {
  test("opens from the edit page; with no documents it says so, and passes the accessibility check", async ({ page }) => {
    await page.goto(`/admin/parcels/${target().parcel}/edit`);
    await page.getByTestId("land-report-link").click();
    await expect(page).toHaveURL(new RegExp(`/admin/parcels/${target().parcel}/report$`));
    await hydrated(submitButton(page));
    await expect(page.getByTestId("report-no-documents")).toBeVisible();
    await expect(page.getByTestId("no-reports")).toHaveText("No land reports yet.");
    await expect(page.getByText("invented sample", { exact: false }).first()).toBeVisible();
    await expectNoViolations(page);
  });

  test("a report with a Pass citing an uploaded document previews the change, then updates the check", async ({ page }) => {
    const { parcel, option, criterion } = target();

    // Upload a sample document on the assessment page; its section links to the report.
    await page.goto(`/assessment/${parcel}`);
    const upload = page.getByRole("form", { name: "Upload a document" });
    await hydrated(upload.getByRole("button", { name: "Upload document" }));
    await upload.getByLabel("Title").fill(titleFor());
    await upload.getByLabel("Kind").selectOption({ label: "Photo" });
    await upload.getByLabel("File").setInputFiles({ name: "site.png", mimeType: "image/png", buffer: PNG });
    await upload.getByLabel(SAMPLE_CONFIRMATION).check();
    await upload.getByRole("button", { name: "Upload document" }).click();
    await expect(page.getByTestId("documents-notice")).toHaveText(/^Uploaded\./);
    await page.getByTestId("documents-report-link").click();
    await expect(page).toHaveURL(new RegExp(`/admin/parcels/${parcel}/report$`));
    await hydrated(submitButton(page));

    await expect(preview(page).getByTestId("outcome-invalid")).toBeVisible();
    await page.getByLabel("Date of inspection").fill(INSPECTED);
    await page.getByRole("checkbox", { name: new RegExp(`\\(${option}\\)`) }).check();
    const group = finding(page, criterion);
    await group.getByLabel("Finding").selectOption({ label: "Pass" });
    await group.getByLabel("Reason").fill("No encroachment or competing claim seen on site (invented sample).");
    await group.getByRole("checkbox", { name: new RegExp(`${titleFor().replace(/[()]/g, "\\$&")}.*version 1`) }).check();

    // The preview says, in words, what the report changes before it is submitted.
    await expect(preview(page).getByTestId("outcome-changes")).toContainText("Gate 1: Verification required → Eligible");
    await expect(page.getByTestId("outcome-announcement")).toContainText("Outcome preview updated");

    await submitButton(page).click();
    const notice = page.getByTestId("report-notice");
    await expect(notice).toHaveText(/^Land report submitted\./);
    await expect(notice).toBeFocused();
    const report = page.getByTestId("land-report");
    await expect(report).toHaveCount(1);
    await expect(report).toContainText("Inspection of 1 Dec 2026");
    await expect(report).toContainText("In effect");
    await expect(report).toContainText(`${criterion}: Pass`);
    await expect(report.getByRole("link", { name: new RegExp(`version 1`) })).toHaveAttribute("href", /^\/documents\/[0-9a-f-]{36}\/1$/);
    // The form starts again, empty.
    await expect(page.getByLabel("Date of inspection")).toHaveValue("");
    await expect(page.locator("body")).not.toContainText(BANNED);
  });

  test("the assessment page shows the check passed, with its evidence linking to the download, and passes the accessibility check", async ({ page }) => {
    const { parcel, option, criterion } = target();
    await page.goto(`/assessment/${parcel}?option=${option}`);
    const row = page.getByRole("row").filter({ hasText: criterion }).filter({ visible: true }).first();
    await expect(row).toContainText("Pass");
    const download = page.getByTestId("evidence-download").filter({ visible: true }).first();
    await expect(download).toHaveAttribute("href", /^\/documents\/[0-9a-f-]{36}\/1$/);
    // The production check found the download link too close to its evidence
    // link (axe target-size, WCAG 2.2 2.5.8) only with a report in effect.
    await expectNoViolations(page);
  });

  test("the report is on Recent changes as a Land report, and Land report in the parcel's history", async ({ page }) => {
    const { parcel } = target();
    await page.goto("/admin/changes?kind=report");
    const entry = page.locator("[data-kind=report]").filter({ hasText: parcel }).filter({ visible: true }).first();
    await expect(entry).toContainText("Land report");
    await expect(entry).toContainText("Land report, inspection of 1 Dec 2026");
    await entry.getByRole("link", { name: parcel }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/parcels/${parcel}/report$`));

    await page.goto(`/admin/parcels/${parcel}/edit`);
    await expect(page.getByTestId("history-entry").first()).toContainText("Land report");
  });

  test("refuses a Pass with no document and a report with no option, beside the fields, and passes the accessibility check", async ({ page }) => {
    const { criterion } = target();
    await openReport(page);
    await page.getByLabel("Date of inspection").fill(INSPECTED);
    const group = finding(page, criterion);
    await group.getByLabel("Finding").selectOption({ label: "Fail" });
    await group.getByLabel("Reason").fill("A fence crosses the boundary (invented sample).");
    await submitButton(page).click();

    const summary = page.getByTestId("report-error-summary");
    await expect(summary).toBeFocused();
    await expect(page.getByTestId("report-options")).toContainText("Choose at least one option");
    await expect(group).toContainText("“Fail” must cite at least one document");
    await expect(page.getByTestId("report-notice")).toHaveText(/^Nothing was submitted\./);
    await expect(page.getByTestId("land-report")).toHaveCount(1);
    await expectNoViolations(page);
  });

  test("Undo in the parcel's history reverses the report, which then reads as undone", async ({ page }) => {
    const { parcel, criterion } = target();
    await page.goto(`/admin/parcels/${parcel}/edit`);
    const undo = page.getByRole("button", { name: /^Undo the latest change/ });
    await hydrated(undo);
    await undo.click();
    await expect(page.getByTestId("edit-notice")).toContainText("Undone.");

    await openReport(page);
    const report = page.getByTestId("land-report");
    await expect(report).toContainText("Undone");
    await expect(report.getByTestId("report-undone")).toContainText("the checks and evidence it set were put back");
    await expectNoViolations(page);

    await page.goto(`/assessment/${parcel}?option=${target().option}`);
    const row = page.getByRole("row").filter({ hasText: criterion }).filter({ visible: true }).first();
    await expect(row).toContainText("Unknown");
  });
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("the report URL is not found, and the Documents section has no report link", async ({ page }) => {
    const response = await page.goto(`/admin/parcels/${target().parcel}/report`);
    expect(response?.status()).toBe(404);
    await expect(submitButton(page)).toHaveCount(0);
    await page.goto(`/assessment/${target().parcel}`);
    await expect(page.getByTestId("documents")).toBeVisible();
    await expect(page.getByTestId("documents-report-link")).toHaveCount(0);
  });
});
