import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import {
  buildTrackerRows,
  lastChangeLabel,
  checkDraft,
  draftFrom,
  dueLabel,
  editedSummary,
  editFrom,
  statusLabel,
  type TrackerRow,
} from "@/lib/action-tracker";
import { buildDefaultActions } from "@/lib/actions";
import { recommendParcel } from "@/lib/decision-engine";
import { OUTCOME_LABELS } from "@/lib/overview";
import { APPROVAL_STATUSES, type ActionRow, type Parcel } from "@/lib/types";
import { ACTION_TEXT_MAX, validateParcels } from "@/lib/validation";

// Ticket 18: data for the action tracker screen (ARCHITECTURE.md §10.4).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;
const defaults = buildDefaultActions(parcels);

function savedRow(overrides: Partial<ActionRow> = {}): ActionRow {
  return {
    ...defaults[0]!,
    responsibleAgency: "JKPTG",
    nextAction: "Prepare joint site validation note",
    approvalStatus: "in_consultation",
    dueDate: "2027-01-15",
    reviewTrigger: "Funding confirmed",
    version: 3,
    updatedAt: "2026-12-03T10:00:00.000Z",
    ...overrides,
  };
}

describe("buildTrackerRows", () => {
  it("shows every parcel's default when nothing is saved, in parcel order", () => {
    const rows = buildTrackerRows(parcels, []);
    expect(rows.map((r) => r.action)).toEqual(defaults);
    expect(rows.map((r) => r.action.parcelId)).toEqual(parcels.map((p) => p.id));
    expect(rows.every((r) => !r.edited)).toBe(true);
  });

  it("shows each parcel's engine outcome as its pathway", () => {
    const rows = buildTrackerRows(parcels, []);
    rows.forEach((row, i) => {
      expect(row.pathway).toBe(OUTCOME_LABELS[recommendParcel(parcels[i]!).outcome]);
    });
    expect(rows.find((r) => r.action.parcelId === "DL-SEL-001")?.pathway).toBe("Repurpose");
  });

  it("replaces a default with the saved row and marks it edited", () => {
    const saved = savedRow();
    const rows = buildTrackerRows(parcels, [saved]);
    expect(rows[0]).toEqual({ action: saved, pathway: "Repurpose", edited: true, lastChange: null });
    expect(rows.slice(1).map((r) => r.action)).toEqual(defaults.slice(1));
  });

  it("names who last changed an edited row, in Malaysian time (ticket 22)", () => {
    const rows = buildTrackerRows(
      parcels,
      [savedRow()],
      [
        { parcelId: "DL-SEL-001", changedBy: "Aisha Rahman", changedAt: "2026-12-04T17:30:00.000Z" },
        // A change for a row now showing its default (reset since) is ignored.
        { parcelId: parcels[1]!.id, changedBy: "Ben Tan", changedAt: "2026-12-04T10:00:00.000Z" },
      ],
    );
    // 17:30 UTC is 01:30 the next day in Kuala Lumpur.
    expect(rows[0]!.lastChange).toBe("Last changed by Aisha Rahman, 5 Dec 2026");
    expect(rows.slice(1).every((r) => r.lastChange === null)).toBe(true);
  });

  it("says when the editor of a change was not recorded", () => {
    expect(lastChangeLabel({ changedBy: null, changedAt: "2026-12-03T02:00:00Z" })).toBe(
      "Last changed 3 Dec 2026, editor not recorded",
    );
  });

  it("ignores saved rows for parcels that no longer exist", () => {
    const rows = buildTrackerRows(parcels, [savedRow({ parcelId: "DL-XXX-999" })]);
    expect(rows.map((r) => r.action)).toEqual(defaults);
  });
});

describe("labels", () => {
  it("names the four statuses, none of them approved", () => {
    expect(APPROVAL_STATUSES.map(statusLabel)).toEqual(["Not started", "In consultation", "Pending approval", "On hold"]);
  });

  it("formats due dates and says when there is none", () => {
    expect(dueLabel("2027-01-15")).toBe("15 Jan 2027");
    expect(dueLabel(null)).toBe("Not recorded");
  });

  it("summarises how many rows are edited", () => {
    const row = (edited: boolean) => ({ edited }) as TrackerRow;
    expect(editedSummary([row(false), row(false)])).toBe("2 parcels · none edited");
    expect(editedSummary([row(true), row(false)])).toBe("2 parcels · 1 edited");
    expect(editedSummary([row(true)])).toBe("1 parcel · 1 edited");
  });
});

describe("drafts", () => {
  it("starts from the row, with a blank due date for none", () => {
    expect(draftFrom(savedRow())).toEqual({
      responsibleAgency: "JKPTG",
      nextAction: "Prepare joint site validation note",
      approvalStatus: "in_consultation",
      dueDate: "2027-01-15",
      reviewTrigger: "Funding confirmed",
    });
    expect(draftFrom(savedRow({ dueDate: null })).dueDate).toBe("");
  });

  it("sends the parcel and the version the edit started from", () => {
    const row = savedRow({ version: 7 });
    expect(editFrom(row, draftFrom(row))).toEqual({ parcelId: row.parcelId, ...draftFrom(row), version: 7 });
  });

  it("accepts a valid draft and gives the trimmed row to show while saving", () => {
    const row = savedRow();
    const result = checkDraft(row, { ...draftFrom(row), nextAction: "  Arrange a site visit  ", dueDate: "", approvalStatus: "on_hold" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.edit).toEqual({ ...editFrom(row, draftFrom(row)), nextAction: "Arrange a site visit", dueDate: null, approvalStatus: "on_hold" });
    expect(result.optimistic).toEqual({ ...row, nextAction: "Arrange a site visit", dueDate: null, approvalStatus: "on_hold" });
  });

  it("returns field errors for an invalid draft", () => {
    const row = savedRow();
    const result = checkDraft(row, {
      ...draftFrom(row),
      responsibleAgency: "   ",
      reviewTrigger: "x".repeat(ACTION_TEXT_MAX + 1),
      approvalStatus: "approved",
      dueDate: "2027-02-30",
    });
    expect(result).toEqual({
      ok: false,
      errors: {
        responsibleAgency: "Responsible agency is required.",
        reviewTrigger: `Review trigger must be ${ACTION_TEXT_MAX} characters or fewer (it has ${ACTION_TEXT_MAX + 1}).`,
        approvalStatus: "Choose one of: Not started, In consultation, Pending approval, On hold.",
        dueDate: "Enter a real date as YYYY-MM-DD, or leave it blank.",
      },
    });
  });
});
