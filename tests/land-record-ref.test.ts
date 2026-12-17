import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { describeFactChanges, factsToForm, pickFacts, withFacts, validateFactsEdit, validateNewParcelForm, validateParcelEdit, type FactsEditInput } from "@/lib/parcel-edit";
import { isLandRecordRef, landRecordRefPrefix, refMatchesState } from "@/lib/land-records/reference";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeParcel } from "./helpers/builders";

// Ticket 44 (ARCHITECTURE.md §9.4, §10.10, D30): a parcel stores only a
// reference to its land record in the mock MyLAND source, in the form
// MOCK-<state code>-<nnnnn>, set on the Facts tab.

const validated = validateParcels(parcelsJson);
if (!validated.ok) throw new Error("data/parcels.json is invalid");
const byId = (id: string): Parcel => structuredClone(validated.data.find((p) => p.id === id)!);
const SELANGOR = byId("DL-SEL-001");
const LINKED = byId("DL-SEL-017");
const ESTIMATED = byId("DL-WPK-041");

/** A copy of `parcel` with no land record reference. */
function withoutRef(parcel: Parcel): Parcel {
  const copy = structuredClone(parcel);
  delete copy.landRecordRef;
  return copy;
}

function form(overrides: Partial<FactsEditInput> = {}): FactsEditInput {
  return { ...factsToForm(SELANGOR), version: 0, ...overrides };
}

function refErrors(ref: string, state = SELANGOR.state): string | undefined {
  const result = validateFactsEdit(form({ landRecordRef: ref }), state);
  if (result.ok) throw new Error(`expected an error for ${JSON.stringify(ref)}`);
  return result.errors.landRecordRef;
}

describe("the reference form", () => {
  it("is MOCK, a three-letter state code and five digits, upper case", () => {
    expect(isLandRecordRef("MOCK-SEL-00017")).toBe(true);
    for (const bad of ["mock-SEL-00017", "MOCK-SEL-0017", "MOCK-SEL-000170", "MOCK-SE-00017", "REAL-SEL-00017", " MOCK-SEL-00017", "", 17, null]) {
      expect(isLandRecordRef(bad)).toBe(false);
    }
  });

  it("carries the parcel's own state code", () => {
    expect(landRecordRefPrefix("Selangor")).toBe("MOCK-SEL-");
    expect(landRecordRefPrefix("Atlantis")).toBeNull();
    expect(refMatchesState("MOCK-SEL-00017", "Selangor")).toBe(true);
    expect(refMatchesState("MOCK-PRK-00017", "Selangor")).toBe(false);
  });
});

describe("validateFactsEdit: the land record reference", () => {
  it("starts blank on a parcel with none, and holds the reference on one with it", () => {
    expect(factsToForm(SELANGOR).landRecordRef).toBe("");
    expect(factsToForm(LINKED).landRecordRef).toBe("MOCK-SEL-40217");
  });

  it("treats blank as none: the fact is absent, not empty text", () => {
    const result = validateFactsEdit(form({ landRecordRef: "   " }), SELANGOR.state);
    expect(result.ok && "landRecordRef" in result.data.facts).toBe(false);
  });

  it("accepts a reference in the parcel's state, trimmed, and stores lower case as upper case", () => {
    for (const typed of ["MOCK-SEL-00001", "  mock-sel-00001 "]) {
      const result = validateFactsEdit(form({ landRecordRef: typed }), SELANGOR.state);
      expect(result.ok && result.data.facts.landRecordRef).toBe("MOCK-SEL-00001");
    }
  });

  it("refuses a wrong form, naming the parcel's own prefix", () => {
    for (const bad of ["SEL-00001", "MOCK-SEL-1", "MOCK SEL 00001", "MOCK-SEL-0000A", "TITLE 12345"]) {
      expect(refErrors(bad)).toMatch(/^Use the mock form MOCK-SEL-nnnnn, with five digits, such as MOCK-SEL-00001\./);
    }
  });

  it("refuses another state's code", () => {
    expect(refErrors("MOCK-PRK-00001")).toBe("Use this parcel's own state code: the reference starts with MOCK-SEL-.");
  });

  it("refuses control characters", () => {
    expect(refErrors("MOCK-SEL-\u000000001")).toMatch(/control characters/);
  });

  it("on the Add form, checks the form before a state is chosen, and the state code once it is", () => {
    const blank = { ...factsToForm(SELANGOR), landRecordRef: "MOCK-PRK-00001" };
    const noState = validateNewParcelForm({ ...blank, state: "" });
    expect(noState.ok).toBe(false);
    expect(!noState.ok && noState.errors.landRecordRef).toBeFalsy();
    const wrongState = validateNewParcelForm({ ...blank, state: "Selangor" });
    expect(!wrongState.ok && wrongState.errors.landRecordRef).toMatch(/MOCK-SEL-/);
    const right = validateNewParcelForm({ ...blank, state: "Perak", lat: "", lng: "" });
    expect(right.ok && right.data.facts.landRecordRef).toBe("MOCK-PRK-00001");
  });
});

describe("validateParcels: the land record reference", () => {
  const issuesOf = (parcel: unknown) => {
    const result = validateParcels([parcel]);
    return result.ok ? [] : result.issues.filter((i) => i.severity === "error").map((i) => `${i.path}: ${i.message}`);
  };

  it("accepts the seeded references, and a parcel with none", () => {
    expect(validated.ok && validated.data.filter((p) => p.landRecordRef !== undefined).map((p) => p.id)).toEqual([
      "DL-SEL-017",
      "DL-PRK-018",
      "DL-KDH-023",
      "DL-TRG-024",
    ]);
    expect(issuesOf(makeParcel({ landRecordRef: "MOCK-SEL-00001" }))).toEqual([]);
  });

  it("refuses a bad form, another state's code and a reference on an estimated lot", () => {
    expect(issuesOf(makeParcel({ landRecordRef: "MOCK-SEL-1" }))).toEqual([
      'parcels[0].landRecordRef: must have the form MOCK-<state code>-<five digits>, such as MOCK-SEL-00017, got "MOCK-SEL-1"',
    ]);
    expect(issuesOf(makeParcel({ landRecordRef: "MOCK-PRK-00001" }))).toEqual([
      'parcels[0].landRecordRef: must start with MOCK-SEL-, the parcel\'s own state code, got "MOCK-PRK-00001"',
    ]);
    expect(issuesOf({ ...ESTIMATED, landRecordRef: "MOCK-WPK-00001" })).toEqual([
      "parcels[0].landRecordRef: must be absent on an estimated lot: it is a share of a learning figure, not a lot",
    ]);
  });
});

describe("withFacts", () => {
  it("removes a cleared reference instead of keeping the stored one, and keeps everything that is not a fact", () => {
    const cleared = withFacts(LINKED, pickFacts(withoutRef(LINKED)));
    expect(Object.hasOwn(cleared, "landRecordRef")).toBe(false);
    expect(cleared).toEqual(withoutRef(LINKED));
    expect(withFacts(SELANGOR, { ...pickFacts(SELANGOR), landRecordRef: "MOCK-SEL-00001" })).toEqual({ ...SELANGOR, landRecordRef: "MOCK-SEL-00001" });
  });
});

describe("validateParcelEdit and the history line", () => {
  it("refuses setting a reference on an estimated lot", () => {
    const result = validateParcelEdit(ESTIMATED, { ...ESTIMATED, landRecordRef: "MOCK-WPK-00001" });
    expect(result.ok).toBe(false);
  });

  it("accepts setting, changing and clearing one on a synthetic parcel", () => {
    expect(validateParcelEdit(SELANGOR, { ...SELANGOR, landRecordRef: "MOCK-SEL-00001" }).ok).toBe(true);
    expect(validateParcelEdit(LINKED, withoutRef(LINKED)).ok).toBe(true);
  });

  it("names a reference that was set, changed or cleared", () => {
    expect(describeFactChanges(SELANGOR, { ...SELANGOR, landRecordRef: "MOCK-SEL-00001" })).toEqual([
      "Land record reference: None → MOCK-SEL-00001",
    ]);
    expect(describeFactChanges(LINKED, { ...LINKED, landRecordRef: "MOCK-SEL-00002" })).toEqual([
      "Land record reference: MOCK-SEL-40217 → MOCK-SEL-00002",
    ]);
    expect(describeFactChanges(LINKED, withoutRef(LINKED))).toEqual(["Land record reference: MOCK-SEL-40217 → None"]);
  });
});
