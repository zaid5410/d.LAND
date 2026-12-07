import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DIMENSION_LABELS, PATHWAY_LABELS, recommendParcel } from "@/lib/decision-engine";
import { insertTable, TABLES, toRows } from "@/lib/parcel-rows";
import type { Parcel } from "@/lib/types";
import { PARCELS } from "./fixture";
import { STORAGE, withOwner } from "./support/accounts";
import { hydrated } from "./support/hydration";

// Editing a parcel's options, checks, ratings and evidence, with the outcome
// preview (ticket 38; ARCHITECTURE.md §10.7, D27). Runs at 1280 px and 360 px,
// signed in as the test admin (playwright.config.ts). Each width edits its own
// synthetic parcel and estimated lot, which no other journey test uses, and
// leaves them back as seeded. A saved check change moves a parcel's outcome,
// so these projects run after the journeys that count outcomes.

const BANNED = /\b(approved|recommended action|savings|live)\b/i;
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

const narrow = () => test.info().project.name.endsWith("360");
/** The synthetic parcel each width edits: each has an option with an unknown Gate 1 check. */
const parcelFor = () => (narrow() ? "DL-KTN-036" : "DL-JHR-035");
/** The estimated lot each width edits. */
const estimatedFor = () => (narrow() ? "DL-JHR-109" : "DL-JHR-108");

function original(id: string): Parcel {
  return structuredClone(PARCELS.find((p) => p.id === id)!);
}

/** The first unknown check on the parcel: its option's position, the option, and the criterion. */
function firstUnknown(parcel: Parcel) {
  for (const [index, option] of parcel.options.entries()) {
    const check = option.checks.find((c) => c.status === "unknown");
    if (check) return { index, option, criterion: check.criterion };
  }
  throw new Error(`${parcel.id} has no unknown check`);
}

/**
 * Puts the parcel back as seeded, with no history: facts, evidence and
 * options, from `parcel_originals`, with the owner role and the same row
 * building the app and the seed use. The app's own Revert is tested below.
 */
async function reset(id: string): Promise<void> {
  const seeded = original(id);
  await withOwner(async (client) => {
    await client.query("BEGIN");
    await client.query("DELETE FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [id]);
    await client.query("UPDATE parcels SET version = 0, updated_at = NULL, updated_by = NULL WHERE id = $1", [id]);
    await client.query("DELETE FROM evidence WHERE parcel_id = $1", [id]);
    await client.query("DELETE FROM options WHERE parcel_id = $1", [id]);
    const rows = toRows([seeded]);
    for (const { table, columns } of TABLES) if (table !== "parcels") await insertTable(client, table, columns, rows[table]);
    await client.query("COMMIT");
  });
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await reset(parcelFor());
  await reset(estimatedFor());
});

test.afterAll(async () => {
  await reset(parcelFor());
  await reset(estimatedFor());
});

const notice = (page: Page) => page.getByTestId("edit-notice");
const history = (page: Page) => page.getByTestId("history-entry");
const sections = (page: Page) => page.getByTestId("option-section");
const saveButton = (page: Page) => page.getByRole("button", { name: "Save options and evidence" });
/** The preview shown at this width: beside the form at 1280 px, above Save at 360 px. */
const preview = (page: Page) => page.getByTestId("outcome-preview").filter({ visible: true });

async function openOptions(page: Page, id: string): Promise<Locator> {
  await page.goto(`/admin/parcels/${id}/edit?tab=options`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Edit parcel · ${id}`);
  const save = saveButton(page);
  await hydrated(save);
  return save;
}

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
}

test("the Options and evidence tab opens from the edit page and by its URL", async ({ page }) => {
  const id = parcelFor();
  await page.goto(`/admin/parcels/${id}/edit`);
  const tabs = page.getByRole("navigation", { name: "Parts of the parcel to edit" });
  await expect(tabs.getByRole("link", { name: "Facts" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Options and evidence" }).click();
  await expect(page).toHaveURL(`/admin/parcels/${id}/edit?tab=options`);
  await expect(tabs.getByRole("link", { name: "Options and evidence" })).toHaveAttribute("aria-current", "page");
  await expect(sections(page)).toHaveCount(original(id).options.length);
  await expect(page.getByTestId("evidence-item")).toHaveCount(original(id).evidence.length);
  await expect(page.getByRole("button", { name: "Save facts" })).toHaveCount(0);
});

test("a check change shows in the preview, in words, then saves and moves the outcome", async ({ page }) => {
  const id = parcelFor();
  const seeded = original(id);
  const { index, option, criterion } = firstUnknown(seeded);
  await openOptions(page, id);
  await expect(preview(page).getByTestId("outcome-unchanged")).toBeVisible();

  // The engine's own answer for the draft, worked out here the same way.
  const draft = structuredClone(seeded);
  draft.options[index]!.checks.find((c) => c.criterion === criterion)!.status = "pass";
  const expected = recommendParcel(draft);

  await sections(page).nth(index).getByLabel(`${criterion}: status`).selectOption("pass");
  const changes = preview(page).getByTestId("outcome-changes");
  await expect(changes).toContainText("Gate 1: Verification required → Eligible");
  await expect(page.getByTestId("outcome-announcement")).toContainText("Outcome preview updated.");

  await saveButton(page).click();
  await expect(notice(page)).toContainText("Saved.");
  await expect(notice(page)).toBeFocused();
  await expect(page.getByTestId("parcel-version")).toHaveText("1");
  await expect(history(page).first()).toContainText(`Option ${option.id}: ${criterion}: Unknown → Pass`);
  await expect(history(page).first()).toContainText("Changed by E2E Admin");
  // The form starts again from the stored parcel, so the preview shows no change.
  await expect(preview(page).getByTestId("outcome-unchanged")).toBeVisible();

  // Everyone sees the new outcome on the decision matrix.
  await page.goto(`/assessment/${id}`);
  const summary = page.getByRole("region", { name: /^(Suggested for review|Further review)/ });
  if (expected.outcome === "further_review") {
    await expect(summary.getByRole("heading", { level: 2 })).toContainText("Further review");
  } else {
    await expect(summary.getByRole("heading", { level: 2 })).toContainText(`Suggested for review: ${PATHWAY_LABELS[expected.outcome]}`);
  }
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});

test("evidence is added and cited, and cannot be removed while a check still cites it", async ({ page }) => {
  const id = parcelFor();
  const seeded = original(id);
  const newId = `E${seeded.evidence.length + 1}`;
  await openOptions(page, id);

  await page.getByRole("button", { name: "Add evidence item" }).click();
  const added = page.getByTestId("evidence-item").last();
  await added.getByLabel("Description").fill("Site visit note (synthetic)");
  await added.getByLabel("Source").fill("Invented for the demonstration");
  await added.getByLabel("As of").fill("2026-12-01");
  const ownership = sections(page).first().getByRole("group", { name: "Ownership: evidence cited" });
  await ownership.getByLabel("New 1").check();
  await saveButton(page).click();
  await expect(notice(page)).toContainText("Saved.");
  await expect(history(page).first()).toContainText(`Evidence ${newId} added`);
  const historyCount = await history(page).count();

  // Remove it while the check still cites it: refused, beside the field.
  await page.getByRole("button", { name: `Remove evidence ${newId}` }).click();
  const cited = sections(page).first().getByRole("group", { name: "Ownership: evidence cited" });
  await expect(cited).toContainText(`Cites evidence ${newId}, which is being removed.`);
  await expect(preview(page).getByTestId("outcome-invalid")).toHaveText("Fix the highlighted fields to see the outcome.");
  await saveButton(page).click();
  await expect(page.getByTestId("options-error-summary")).toBeFocused();
  await expect(notice(page)).toContainText("Nothing was saved.");
  await expectNoViolations(page);

  await page.reload();
  await expect(page.getByTestId("evidence-item")).toHaveCount(seeded.evidence.length + 1);
  await expect(history(page)).toHaveCount(historyCount);
});

test("an option is added, then removed after confirming; Undo and Revert to original put the options back", async ({ page }) => {
  const id = parcelFor();
  const seeded = original(id);
  await openOptions(page, id);

  await page.getByLabel("Pathway for a new option").selectOption("lease_shared");
  await page.getByRole("button", { name: "Add option" }).click();
  await expect(sections(page)).toHaveCount(seeded.options.length + 1);
  await expect(preview(page).getByTestId("outcome-changes")).toContainText("Added");
  const version = Number(await page.getByTestId("parcel-version").innerText());
  await saveButton(page).click();
  await expect(page.getByTestId("parcel-version")).toHaveText(String(version + 1));
  await expect(notice(page)).toContainText("Saved.");
  await expect(history(page).first()).toContainText(new RegExp(`Option ${id}-lease-shared(-2)? added \\(Lease / shared use\\)`));

  // Remove it, after confirming.
  const last = sections(page).last();
  await last.getByRole("button", { name: /^Remove Option/ }).click();
  await last.getByRole("button", { name: "Confirm remove" }).click();
  await expect(sections(page)).toHaveCount(seeded.options.length);
  await saveButton(page).click();
  // Wait for the new version: the notice still says "Saved." from the last save.
  await expect(page.getByTestId("parcel-version")).toHaveText(String(version + 2));
  await expect(history(page).first()).toContainText(new RegExp(`Option ${id}-lease-shared(-2)? removed`));

  // Undo the removal: the option is back. Open the editor afresh first, as
  // parcel-edit.spec.ts does, so the Undo button is the one the server just
  // rendered for the removal, not one left from a render still settling.
  await openOptions(page, id);
  const undo = page.getByRole("button", { name: /^Undo the latest change/ });
  await expect(undo).toHaveAccessibleName(new RegExp(`Option ${id}-lease-shared(-2)? removed`));
  await hydrated(undo);
  // One click sends one Server Action call; record what it sent, and the
  // parcel's latest history entries, so a refusal says why.
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") sent.push(request.postData() ?? "");
  });
  await undo.click();
  await expect(notice(page)).toHaveText(/Undone\.|Only the latest change/);
  const latest = await withOwner(async (client) => {
    const { rows } = await client.query(
      "SELECT id::text, event, summary FROM change_log WHERE entity = 'parcel' AND entity_id = $1 ORDER BY id DESC LIMIT 4",
      [id],
    );
    return rows.map((r) => `${r.id} ${r.event}: ${r.summary}`).join("\n");
  });
  expect(sent, `Requests sent by the Undo click:\n${sent.join("\n")}\nLatest entries:\n${latest}`).toHaveLength(1);
  await expect(notice(page), `Requests sent:\n${sent.join("\n")}\nLatest entries:\n${latest}`).toContainText("Undone.");
  await expect(sections(page)).toHaveCount(seeded.options.length + 1);

  // Revert to original: the seeded options, evidence and checks.
  await page.getByRole("button", { name: "Revert to original" }).click();
  await page.getByRole("button", { name: "Confirm revert" }).click();
  await expect(notice(page)).toContainText("Reverted.");
  await expect(sections(page)).toHaveCount(seeded.options.length);
  await expect(page.getByTestId("evidence-item")).toHaveCount(seeded.evidence.length);
  const { index, criterion } = firstUnknown(seeded);
  await expect(sections(page).nth(index).getByLabel(`${criterion}: status`)).toHaveValue("unknown");
  await expect(page.getByTestId("revert-unavailable")).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
});

test("an estimated lot opens on Options and evidence, and a rating change saves", async ({ page }) => {
  const id = estimatedFor();
  await page.goto(`/admin/parcels/${id}/edit`);
  const save = saveButton(page);
  await hydrated(save);
  await expect(page.getByText("Estimated, for learning only")).toBeVisible();
  const label = `${DIMENSION_LABELS.publicNeed}: rating`;
  await sections(page).first().getByLabel(label).selectOption("3");
  await save.click();
  await expect(notice(page)).toContainText("Saved.");
  await expect(history(page).first()).toContainText(`${DIMENSION_LABELS.publicNeed} rating: Unknown → 3`);

  // Its facts stay locked.
  await page.getByRole("navigation", { name: "Parts of the parcel to edit" }).getByRole("link", { name: "Facts" }).click();
  await expect(page.getByTestId("facts-locked")).toBeVisible();
});

test("the tab passes the accessibility check with the preview showing a change, and has no banned word", async ({ page }) => {
  const id = parcelFor();
  const { index, criterion } = firstUnknown(original(id));
  await openOptions(page, id);
  // A fail needs a reason: with none, the preview waits for one instead of guessing.
  await sections(page).nth(index).getByLabel(`${criterion}: reason`).fill("");
  await sections(page).nth(index).getByLabel(`${criterion}: status`).selectOption("fail");
  await expect(preview(page)).toContainText("Fix the highlighted fields to see the outcome.");
  await expect(sections(page).nth(index).getByText('Explain why this check is "Fail".')).toBeVisible();
  await sections(page).nth(index).getByLabel(`${criterion}: reason`).fill("Encroachment found at inspection (synthetic).");
  await expect(preview(page).getByTestId("outcome-changes")).toContainText("Gate 1: Verification required → Restricted");
  await expectNoViolations(page);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  await expect(page.locator("h1")).toHaveCount(1);
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("the Options and evidence URL is not found", async ({ page }) => {
    const response = await page.goto(`/admin/parcels/${parcelFor()}/edit?tab=options`);
    expect(response?.status()).toBe(404);
    await expect(saveButton(page)).toHaveCount(0);
  });
});
