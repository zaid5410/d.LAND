import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
// The one banned-word list (ARCHITECTURE.md §11).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";
import { DOCUMENT_MESSAGES, DOWNLOAD_CSP, MAX_DOCUMENT_BYTES, SAMPLE_CONFIRMATION } from "@/lib/documents";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";

// Documents on a parcel (ticket 42; ARCHITECTURE.md §10.9, D29). Runs at
// 1280 px and 360 px (playwright.config.ts), each width on its own parcel,
// which no other journey test uses. Documents change no outcome, count or
// total, so the widths run beside the other journeys; they start after the
// Recent changes journey, whose first entry must be its own edit. Every
// document is removed again with the owner role, before and after.
//
// The files are built here, in memory: no sample document is ever committed.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

/** A valid 1×1 PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
/** A minimal PDF. */
const PDF = Buffer.from("%PDF-1.4\n% invented sample\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");

/** The parcel each width uses. Neither is used by any other journey test. */
function parcelFor(): string {
  return test.info().project.name.endsWith("360") ? "DL-PLS-014" : "DL-KTN-013";
}

function titleFor(): string {
  return `Site photo (sample, ${test.info().project.name})`;
}

async function clear(parcelId: string): Promise<void> {
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity = 'document' AND after ->> 'parcelId' = $1", [parcelId]);
    await client.query("DELETE FROM documents WHERE parcel_id = $1", [parcelId]);
    await client.query("COMMIT");
  });
}

async function openAssessment(page: Page, parcelId: string) {
  await page.goto(`/assessment/${parcelId}`);
  const section = page.getByTestId("documents");
  await expect(section.getByRole("heading", { level: 2, name: "Documents" })).toBeVisible();
  return section;
}

async function expectNoAxeIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
}

const uploadForm = (page: Page) => page.getByRole("form", { name: "Upload a document" });

// The tests build on each other (upload, new version, archive), so they run in order.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await clear(parcelFor());
});

test.afterAll(async () => {
  await clear(parcelFor());
});

test.describe("as an administrator", () => {
  test("a parcel with no documents says so, and passes the accessibility check", async ({ page }) => {
    const section = await openAssessment(page, parcelFor());
    await expect(section.getByTestId("documents-empty")).toHaveText("No documents yet.");
    await expect(section).toContainText("invented sample");
    await expect(uploadForm(page)).toBeVisible();
    await expectNoAxeIssues(page);
  });

  test("refuses an HTML file named .png and a file over 4 MB, beside the file field, and lists nothing", async ({ page }) => {
    await openAssessment(page, parcelFor());
    const form = uploadForm(page);
    await hydrated(form.getByRole("button", { name: "Upload document" }));
    await form.getByLabel("Title").fill(titleFor());
    await form.getByLabel("Kind").selectOption({ label: "Photo" });
    await form.getByLabel(SAMPLE_CONFIRMATION).check();

    await form.getByLabel("File").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("<!doctype html><script>alert(1)</script>") });
    await form.getByRole("button", { name: "Upload document" }).click();
    await expect(form.getByTestId("document-error-file")).toHaveText(DOCUMENT_MESSAGES.fileType);
    await expect(form.getByLabel("File")).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByTestId("document-error-summary")).toBeFocused();

    const big = Buffer.alloc(MAX_DOCUMENT_BYTES + 1);
    PNG.copy(big, 0, 0, 8);
    await form.getByLabel("File").setInputFiles({ name: "big.png", mimeType: "image/png", buffer: big });
    await form.getByRole("button", { name: "Upload document" }).click();
    await expect(form.getByTestId("document-error-file")).toHaveText(DOCUMENT_MESSAGES.fileTooLarge);

    await page.reload();
    await expect(page.getByTestId("documents-empty")).toBeVisible();
  });

  test("uploads a PNG, lists it with its details, and logs it on Recent changes", async ({ page }) => {
    await openAssessment(page, parcelFor());
    const form = uploadForm(page);
    await hydrated(form.getByRole("button", { name: "Upload document" }));
    await form.getByLabel("Title").fill(titleFor());
    await form.getByLabel("Kind").selectOption({ label: "Photo" });
    await form.getByLabel("File").setInputFiles({ name: "site.png", mimeType: "image/png", buffer: PNG });
    await form.getByLabel(SAMPLE_CONFIRMATION).check();
    await form.getByRole("button", { name: "Upload document" }).click();

    const notice = page.getByTestId("documents-notice");
    await expect(notice).toHaveText(/^Uploaded\. The document is listed above/);
    await expect(notice).toBeFocused();
    const doc = page.getByTestId("document").filter({ hasText: titleFor() });
    await expect(doc).toHaveCount(1);
    await expect(doc.getByTestId("document-details")).toHaveText(new RegExp(`^Version 1 · PNG image, ${PNG.byteLength} bytes · Uploaded by .+, \\d`));
    await expect(doc).toContainText("Photo");

    await page.goto("/admin/changes?kind=document");
    const entry = page.locator("[data-kind=document]").filter({ hasText: titleFor() }).filter({ visible: true }).first();
    await expect(entry).toContainText("Uploaded");
    await entry.getByRole("link", { name: new RegExp(parcelFor()) }).click();
    await expect(page).toHaveURL(new RegExp(`/assessment/${parcelFor()}#documents$`));
  });

  test("downloads it as an attachment with the same bytes and the sandbox headers", async ({ page }) => {
    const section = await openAssessment(page, parcelFor());
    const link = section.getByTestId("document").filter({ hasText: titleFor() }).getByTestId("document-download");
    const href = await link.getAttribute("href");
    expect(href).toMatch(/^\/documents\/[0-9a-f-]{36}\/1$/);

    const response = await page.request.get(href!);
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["content-type"]).toBe("image/png");
    expect(headers["content-disposition"]).toBe(`attachment; filename="site.png"; filename*=UTF-8''site.png`);
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["content-security-policy"]).toBe(DOWNLOAD_CSP);
    expect(headers["cache-control"]).toBe("private, no-store");
    expect(Buffer.compare(await response.body(), PNG)).toBe(0);

    const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
    expect(download.suggestedFilename()).toBe("site.png");
  });

  test("uploads a new version, keeping version 1 under Earlier versions", async ({ page }) => {
    const section = await openAssessment(page, parcelFor());
    const doc = section.getByTestId("document").filter({ hasText: titleFor() });
    await doc.getByText("Upload a new version").click();
    const form = doc.getByRole("form", { name: `Upload a new version of ${titleFor()}` });
    await hydrated(form.getByRole("button", { name: "Upload new version" }));
    await form.getByLabel("File").setInputFiles({ name: "site-v2.pdf", mimeType: "application/pdf", buffer: PDF });
    await form.getByLabel(SAMPLE_CONFIRMATION).check();
    await form.getByRole("button", { name: "Upload new version" }).click();

    await expect(page.getByTestId("documents-notice")).toHaveText(/^Uploaded a new version/);
    await expect(doc.getByTestId("document-details")).toHaveText(/^Version 2 · PDF, \d+ bytes · /);
    await doc.getByTestId("earlier-versions").getByText(/Earlier versions \(1\)/).click();
    const v1 = doc.getByTestId("earlier-versions").getByRole("link", { name: /Version 1/ });
    await expect(v1).toHaveAttribute("href", /\/1$/);
    expect((await page.request.get((await v1.getAttribute("href"))!)).status()).toBe(200);
  });

  test("archives it after confirmation, lists it under Archived documents, and restores it", async ({ page }) => {
    const section = await openAssessment(page, parcelFor());
    const doc = section.getByTestId("document-list").getByTestId("document").filter({ hasText: titleFor() });
    const archive = doc.getByRole("button", { name: /^Archive/ });
    await hydrated(archive);
    await archive.click();
    await doc.getByRole("button", { name: "Confirm archive" }).click();
    await expect(page.getByTestId("documents-notice")).toHaveText(/^Archived/);

    await expect(section.getByTestId("document-list")).toHaveCount(0);
    const archived = section.getByTestId("archived-documents");
    await archived.getByText("Archived documents (1)").click();
    const kept = archived.getByTestId("document").filter({ hasText: titleFor() });
    await expect(kept).toContainText(/Archived by .+/);
    // Still downloadable.
    expect((await page.request.get((await kept.getByTestId("document-download").getAttribute("href"))!)).status()).toBe(200);

    await kept.getByRole("button", { name: /^Restore/ }).click();
    await expect(page.getByTestId("documents-notice")).toHaveText(/^Restored/);
    await expect(section.getByTestId("document-list").getByTestId("document").filter({ hasText: titleFor() })).toHaveCount(1);
    await expect(section.getByTestId("archived-documents")).toHaveCount(0);
  });

  test("the page with documents passes the accessibility check, and shows no banned word", async ({ page }) => {
    await openAssessment(page, parcelFor());
    await expectNoAxeIssues(page);
    // Every message the forms can show, too.
    const form = uploadForm(page);
    await hydrated(form.getByRole("button", { name: "Upload document" }));
    await form.getByRole("button", { name: "Upload document" }).click();
    await expect(form.getByTestId("document-error-summary")).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(BANNED);
    for (const message of Object.values(DOCUMENT_MESSAGES)) expect(message).not.toMatch(BANNED);
  });
});

test.describe("as a user", () => {
  test.use({ storageState: STORAGE.user });

  test("sees the list and downloads, with no upload, version, archive or restore control", async ({ page }) => {
    const section = await openAssessment(page, parcelFor());
    const doc = section.getByTestId("document").filter({ hasText: titleFor() });
    await expect(doc).toHaveCount(1);
    const href = (await doc.getByTestId("document-download").getAttribute("href"))!;
    const response = await page.request.get(href);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-disposition"]).toMatch(/^attachment;/);

    await expect(section.getByRole("form")).toHaveCount(0);
    await expect(section.getByText("Upload a new version")).toHaveCount(0);
    await expect(section.getByRole("button", { name: /Archive|Restore|Upload/ })).toHaveCount(0);
    await expectNoAxeIssues(page);
  });
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a download link goes to the sign-in page", async ({ page }) => {
    const id = await withOwner(async (client) => {
      const { rows } = await client.query<{ id: string }>("SELECT id::text AS id FROM documents WHERE parcel_id = $1 LIMIT 1", [parcelFor()]);
      return rows[0]!.id;
    });
    await page.goto(`/documents/${id}/1`);
    await expect(page).toHaveURL(/\/login\?next=%2Fdocuments%2F/);
  });
});
