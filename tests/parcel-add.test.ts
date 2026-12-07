import { describe, expect, it } from "vitest";
import {
  canUndo,
  CHANGE_EVENT_LABELS,
  emptyNewParcelForm,
  GATE1_CRITERIA,
  NEW_OPTION_NEXT_ACTION,
  newParcel,
  nextParcelId,
  validateNewParcelForm,
  validateParcelEdit,
  type NewParcelForm,
} from "@/lib/parcel-edit";
import { DIMENSIONS } from "@/lib/types";
import { validateParcels } from "@/lib/validation";

// Ticket 39: adding a parcel, and the history events for adding, archiving
// and restoring (ARCHITECTURE.md §10.7, D27).

/** A full Add form for a Selangor parcel. */
function form(overrides: Partial<NewParcelForm> = {}): NewParcelForm {
  return {
    ...emptyNewParcelForm(),
    state: "Selangor",
    district: "Klang",
    ministry: "KKR",
    areaHa: "2.5",
    utilisation: "idle",
    titleStatus: "Registered",
    annualHoldingCostMyr: "12,000",
    indicativeValueMyr: "1500000.50",
    lat: "3.1",
    lng: "101.5",
    ...overrides,
  };
}

function errorsOf(input: unknown) {
  const result = validateNewParcelForm(input);
  if (result.ok) throw new Error(`expected errors, got ${JSON.stringify(result.data)}`);
  return result.errors;
}

describe("validateNewParcelForm", () => {
  it("accepts a full form, and returns the state and typed facts", () => {
    expect(validateNewParcelForm(form())).toEqual({
      ok: true,
      data: {
        state: "Selangor",
        facts: {
          district: "Klang",
          ministry: "KKR",
          areaHa: 2.5,
          utilisation: "idle",
          titleStatus: "Registered",
          annualHoldingCostMyr: 12000,
          indicativeValueMyr: 1500000.5,
          location: { lat: 3.1, lng: 101.5 },
        },
      },
    });
  });

  it("takes blanks as not recorded", () => {
    const result = validateNewParcelForm(form({ titleStatus: " ", annualHoldingCostMyr: "", indicativeValueMyr: "", lat: "", lng: "" }));
    expect(result.ok && result.data.facts).toMatchObject({
      titleStatus: null,
      annualHoldingCostMyr: null,
      indicativeValueMyr: null,
      location: null,
    });
  });

  it.each([
    ["no state", ""],
    ["an unknown state", "Atlantis"],
    ["a state spelt differently", "selangor"],
  ])("rejects %s", (_label, state) => {
    expect(errorsOf(form({ state })).state).toBe("Choose a state from the list.");
  });

  it("rejects each bad fact with its field's message, as the Facts form does", () => {
    const errors = errorsOf(
      form({ district: "", ministry: "", areaHa: "0", utilisation: "", annualHoldingCostMyr: "-1", indicativeValueMyr: "abc", lat: "3.14" }),
    );
    expect(Object.keys(errors).sort()).toEqual(
      ["annualHoldingCostMyr", "areaHa", "district", "indicativeValueMyr", "lat", "ministry", "utilisation"].sort(),
    );
    expect(errors.ministry).toBe("Choose a ministry from the list.");
    expect(errors.utilisation).toBe("Choose a utilisation from the list.");
    expect(errors.lat).toMatch(/one decimal place/);
  });

  it("rejects a point outside the chosen state", () => {
    // Johor Bahru, which is not in Selangor.
    expect(errorsOf(form({ lat: "1.5", lng: "103.7" })).location).toBe(
      "This point is outside Selangor on the state map. Choose a point inside the parcel's own state.",
    );
    // The same point is fine in Johor.
    expect(validateNewParcelForm(form({ state: "Johor", lat: "1.5", lng: "103.7" })).ok).toBe(true);
  });

  it("without a state, reports the state but not that the point is outside it", () => {
    const errors = errorsOf(form({ state: "" }));
    expect(errors).toEqual({ state: "Choose a state from the list." });
  });

  it.each([
    ["an extra field", { ...form(), id: "DL-SEL-999" }],
    ["a version", { ...form(), version: 0 }],
    ["something that is not a form", "state=Selangor"],
    ["null", null],
  ])("rejects %s", (_label, input) => {
    expect(errorsOf(input).form).toMatch(/Reload the page/);
  });
});

describe("nextParcelId", () => {
  it("gives -001 for a state with no parcels", () => {
    expect(nextParcelId("Perlis", [])).toBe("DL-PLS-001");
  });

  it("gives one more than the highest number used, not the count", () => {
    expect(nextParcelId("Selangor", ["DL-SEL-001", "DL-SEL-007", "DL-SEL-003"])).toBe("DL-SEL-008");
  });

  it("ignores other states and other ID forms", () => {
    expect(nextParcelId("Selangor", ["DL-JHR-050", "DL-SEL-0100", "DL-SEL-12", "XDL-SEL-090", "DL-SEL-002"])).toBe("DL-SEL-003");
  });

  it("returns null past 999, and for an unknown state", () => {
    expect(nextParcelId("Selangor", ["DL-SEL-998"])).toBe("DL-SEL-999");
    expect(nextParcelId("Selangor", ["DL-SEL-999"])).toBeNull();
    expect(nextParcelId("Atlantis", [])).toBeNull();
  });
});

describe("newParcel", () => {
  const valid = validateNewParcelForm(form());
  if (!valid.ok) throw new Error("the form above should be valid");
  const parcel = newParcel("DL-SEL-099", "Selangor", valid.data.facts);

  it("passes validateParcels() and the edit rules, with no warning about a missing baseline", () => {
    const result = validateParcels([parcel]);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.warnings.filter((i) => /no retain option/.test(i.message))).toEqual([]);
    expect(validateParcelEdit(parcel, parcel).ok).toBe(true);
  });

  it("has its facts, no evidence, no estimate marker, and one Retain option to assess", () => {
    expect(parcel).toMatchObject({ id: "DL-SEL-099", state: "Selangor", ...valid.data.facts, evidence: [] });
    expect("estimateOf" in parcel).toBe(false);
    expect(parcel.options).toHaveLength(1);
    const option = parcel.options[0]!;
    expect(option).toMatchObject({
      id: "DL-SEL-099-retain",
      pathway: "retain",
      fundingStatus: "unconfirmed",
      nextAction: NEW_OPTION_NEXT_ACTION,
      leadAgency: null,
      reviewDate: null,
    });
    expect(option.checks.map((c) => [c.criterion, c.status])).toEqual(GATE1_CRITERIA.map((c) => [c, "unknown"]));
    expect(DIMENSIONS.map((d) => option.ratings[d].value)).toEqual(DIMENSIONS.map(() => null));
  });
});

describe("history events (ticket 39)", () => {
  it("names adding, archiving and restoring", () => {
    expect(CHANGE_EVENT_LABELS.create).toBe("Added");
    expect(CHANGE_EVENT_LABELS.archive).toBe("Archived");
    expect(CHANGE_EVENT_LABELS.restore).toBe("Restored");
  });

  it("offers Undo for edits, undos and reverts only", () => {
    expect(["update", "undo", "revert"].every((e) => canUndo(e as "update"))).toBe(true);
    expect(canUndo("create")).toBe(false);
    expect(canUndo("archive")).toBe(false);
    expect(canUndo("restore")).toBe(false);
  });
});
