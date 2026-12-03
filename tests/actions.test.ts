import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import {
  agencyToBeConfirmed,
  buildDefaultAction,
  buildDefaultActions,
  FLAG_REVIEW_TRIGGERS,
  mergeActions,
  NO_OPTIONS_NEXT_ACTION,
  PATHWAY_REVIEW_TRIGGERS,
} from "@/lib/actions";
import { recommendParcel } from "@/lib/decision-engine";
import { APPROVAL_STATUSES, type ActionRow, type Parcel } from "@/lib/types";
import { validateActionEdit, validateParcels } from "@/lib/validation";
import { makeCheck, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";

// Ticket 7: action tracker defaults and merge (ARCHITECTURE.md §10.4).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function defaultFor(parcel: Parcel): ActionRow {
  return buildDefaultAction(parcel, recommendParcel(parcel));
}

function savedRow(parcelId: string, overrides: Partial<ActionRow> = {}): ActionRow {
  return {
    parcelId,
    responsibleAgency: "Saved agency",
    nextAction: "Saved next action",
    approvalStatus: "in_consultation",
    dueDate: "2027-05-01",
    reviewTrigger: "Saved trigger",
    version: 3,
    updatedAt: "2026-12-01T09:00:00.000Z",
    ...overrides,
  };
}

describe("buildDefaultActions with the synthetic data", () => {
  const defaults = buildDefaultActions(parcels);
  const byId = new Map(defaults.map((row) => [row.parcelId, row]));

  it("builds one never-saved, not-started row per parcel, in parcel order", () => {
    expect(defaults.map((r) => r.parcelId)).toEqual(parcels.map((p) => p.id));
    for (const row of defaults) {
      expect(row.approvalStatus).toBe("not_started");
      expect(row.version).toBe(0);
      expect(row.updatedAt).toBeNull();
    }
  });

  it("every default row would pass the action editor's validation", () => {
    const ids = parcels.map((p) => p.id);
    for (const row of defaults) {
      const { parcelId, responsibleAgency, nextAction, approvalStatus, dueDate, reviewTrigger, version } = row;
      const result = validateActionEdit(
        { parcelId, responsibleAgency, nextAction, approvalStatus, dueDate, reviewTrigger, version },
        ids,
      );
      expect(result, row.parcelId).toMatchObject({ ok: true });
    }
  });

  it("takes a suggested option's Gate 3 details", () => {
    expect(byId.get("DL-SEL-001")).toMatchObject({
      responsibleAgency: "KPM Development Division",
      nextAction: "Prepare a joint site validation note with JKPTG",
      dueDate: "2027-03-31",
      reviewTrigger: PATHWAY_REVIEW_TRIGGERS.repurpose,
    });
    expect(byId.get("DL-JHR-004")).toMatchObject({
      nextAction: "Record the strategic retention justification",
      reviewTrigger: PATHWAY_REVIEW_TRIGGERS.retain,
    });
  });

  it("uses the further-review next step for tied, missing-evidence and blocked parcels", () => {
    expect(byId.get("DL-PHG-007")).toMatchObject({
      nextAction: "Convene a review panel on the tied options",
      dueDate: "2027-01-31",
      reviewTrigger: FLAG_REVIEW_TRIGGERS.tie,
    });
    expect(byId.get("DL-KDH-003")).toMatchObject({
      nextAction: "Obtain a flood resilience assessment",
      dueDate: "2027-01-31",
      reviewTrigger: FLAG_REVIEW_TRIGGERS.missing_evidence,
    });
    expect(byId.get("DL-SBH-010")).toMatchObject({
      nextAction: "Arrange a site validation visit",
      dueDate: "2027-02-15",
      reviewTrigger: FLAG_REVIEW_TRIGGERS.no_eligible_options,
    });
    expect(byId.get("DL-TRG-012")).toMatchObject({
      nextAction: "Gather missing demand evidence",
      reviewTrigger: FLAG_REVIEW_TRIGGERS.low_score,
    });
  });

  it("never uses banned wording", () => {
    const text = JSON.stringify([defaults, PATHWAY_REVIEW_TRIGGERS, FLAG_REVIEW_TRIGGERS]).toLowerCase();
    for (const word of ["approved", "recommended action", "savings", "live"]) {
      expect(text).not.toMatch(new RegExp(`\\b${word}\\b`));
    }
  });

  it("is deterministic and does not change its input", () => {
    const frozen = deepFreeze(structuredClone(parcels));
    expect(buildDefaultActions(frozen)).toEqual(defaults);
  });
});

describe("buildDefaultAction: which option a further-review row is about", () => {
  const retain = makeOption({ id: "R", pathway: "retain", nextAction: "Retain step", reviewDate: "2027-12-31" });

  it("uses the first suggested option of a tie", () => {
    const parcel = makeParcel({
      options: [
        makeOption({ id: "R", ratings: makeRatings(2) }),
        makeOption({ id: "A", pathway: "repurpose", ratings: makeRatings(4), nextAction: "Step A" }),
        makeOption({ id: "B", pathway: "lease_shared", ratings: makeRatings(4), nextAction: "Step B" }),
      ],
    });
    expect(defaultFor(parcel).nextAction).toBe("Step A");
  });

  it("uses the first option with missing ratings when nothing is suggested", () => {
    const parcel = makeParcel({
      options: [
        retain,
        makeOption({
          id: "M",
          pathway: "repurpose",
          ratings: makeRatings(4, { sustainability: makeRating(null) }),
          nextAction: "Record the missing rating",
          reviewDate: "2027-02-01",
        }),
      ],
    });
    expect(defaultFor(parcel)).toMatchObject({ nextAction: "Record the missing rating", dueDate: "2027-02-01" });
  });

  it("prefers an option needing verification over a restricted one when none is eligible", () => {
    const parcel = makeParcel({
      options: [
        makeOption({ id: "X", checks: [makeCheck({ status: "fail" })], nextAction: "Restricted step" }),
        makeOption({ id: "V", pathway: "lease_shared", checks: [makeCheck({ status: "unknown" })], nextAction: "Verify title" }),
      ],
    });
    expect(defaultFor(parcel).nextAction).toBe("Verify title");
  });

  it("falls back to a restricted option, then to the first option", () => {
    const restricted = makeParcel({
      options: [makeOption({ id: "X", checks: [makeCheck({ status: "fail" })], nextAction: "Restricted step" })],
    });
    expect(defaultFor(restricted).nextAction).toBe("Restricted step");
  });

  it("marks a missing lead agency as to be confirmed by the parcel's ministry", () => {
    const parcel = makeParcel({ ministry: "KPM", options: [makeOption({ leadAgency: null })] });
    expect(defaultFor(parcel).responsibleAgency).toBe(agencyToBeConfirmed("KPM"));
    expect(agencyToBeConfirmed("KPM")).toBe("KPM (to be confirmed)");
  });

  it("keeps a missing review date as no due date", () => {
    const parcel = makeParcel({ options: [makeOption({ reviewDate: null })] });
    expect(defaultFor(parcel).dueDate).toBeNull();
  });

  it("still builds a valid row for a parcel with no options", () => {
    const parcel = makeParcel({ ministry: "KPM", options: [] });
    expect(defaultFor(parcel)).toMatchObject({
      responsibleAgency: "KPM (to be confirmed)",
      nextAction: NO_OPTIONS_NEXT_ACTION,
      dueDate: null,
      reviewTrigger: FLAG_REVIEW_TRIGGERS.no_eligible_options,
    });
  });

  it("only ever produces a status from the allowed list, which has no approved state", () => {
    expect(APPROVAL_STATUSES).not.toContain("approved");
    for (const row of buildDefaultActions(parcels)) expect(APPROVAL_STATUSES).toContain(row.approvalStatus);
  });
});

describe("mergeActions", () => {
  const defaults = buildDefaultActions(parcels);

  it("returns the defaults unchanged when nothing is saved", () => {
    expect(mergeActions(defaults, [])).toEqual(defaults);
  });

  it("replaces only the parcels that have a saved row", () => {
    const saved = [savedRow("DL-PHG-007"), savedRow("DL-SEL-001", { approvalStatus: "on_hold" })];
    const merged = mergeActions(defaults, saved);

    expect(merged.map((r) => r.parcelId)).toEqual(defaults.map((r) => r.parcelId));
    merged.forEach((row, i) => {
      const match = saved.find((s) => s.parcelId === row.parcelId);
      expect(row).toEqual(match ?? defaults[i]);
    });
    expect(merged.filter((row, i) => row !== defaults[i])).toHaveLength(2);
  });

  it("ignores saved rows for parcels that are not in the defaults", () => {
    expect(mergeActions(defaults, [savedRow("DL-XXX-999")])).toEqual(defaults);
  });

  it("does not change its inputs", () => {
    const frozenDefaults = deepFreeze(structuredClone(defaults));
    const frozenSaved = deepFreeze([savedRow("DL-KDH-003")]);
    expect(() => mergeActions(frozenDefaults, frozenSaved)).not.toThrow();
    expect(frozenDefaults).toEqual(defaults);
  });
});
