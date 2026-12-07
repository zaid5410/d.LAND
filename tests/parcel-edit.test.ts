import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { isInsideState } from "@/lib/geo/outline";
import {
  canonicalJson,
  changeSummary,
  describeFactChanges,
  factsToForm,
  NOTHING_CHANGED,
  sameFacts,
  validateFactsEdit,
  validateParcelEdit,
  type FactsEditInput,
} from "@/lib/parcel-edit";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";

// Ticket 37: editing a parcel's facts (ARCHITECTURE.md §9.4, §10.7, D27).

const validated = validateParcels(parcelsJson);
if (!validated.ok) throw new Error("data/parcels.json is invalid");
const PARCELS = validated.data;
const byId = (id: string): Parcel => structuredClone(PARCELS.find((p) => p.id === id)!);

const SELANGOR = byId("DL-SEL-001");
const ESTIMATED = byId("DL-WPK-041");

/** The Facts form for DL-SEL-001, as the page fills it, at version 0. */
function form(overrides: Partial<FactsEditInput> = {}): FactsEditInput {
  return { ...factsToForm(SELANGOR), version: 0, ...overrides };
}

function errorsOf(input: unknown, state = SELANGOR.state) {
  const result = validateFactsEdit(input, state);
  if (result.ok) throw new Error(`expected errors, got ${JSON.stringify(result.data)}`);
  return result.errors;
}

describe("validateFactsEdit", () => {
  it("accepts the form as the page fills it, and returns the parcel's own facts", () => {
    const result = validateFactsEdit(form(), SELANGOR.state);
    expect(result).toEqual({
      ok: true,
      data: {
        version: 0,
        facts: {
          district: "Petaling",
          ministry: "KPM",
          areaHa: 4.2,
          utilisation: "idle",
          titleStatus: "Federal land, reserved for education (synthetic)",
          annualHoldingCostMyr: 86000,
          indicativeValueMyr: 21000000,
          location: { lat: 3.1, lng: 101.6 },
        },
      },
    });
  });

  it("trims text, reads grouped thousands, and treats blanks as not recorded (null), never 0 or empty text", () => {
    const result = validateFactsEdit(
      form({ district: "  Klang  ", titleStatus: "   ", annualHoldingCostMyr: "", indicativeValueMyr: "1,250,000.50", lat: "", lng: "" }),
      SELANGOR.state,
    );
    expect(result.ok && result.data.facts).toMatchObject({
      district: "Klang",
      titleStatus: null,
      annualHoldingCostMyr: null,
      indicativeValueMyr: 1250000.5,
      location: null,
    });
  });

  it("accepts 0 as a known cost, which is not the same as blank", () => {
    const result = validateFactsEdit(form({ annualHoldingCostMyr: "0" }), SELANGOR.state);
    expect(result.ok && result.data.facts.annualHoldingCostMyr).toBe(0);
  });

  it.each([
    ["areaHa", "0", "Must be greater than 0."],
    ["areaHa", "-1", "Enter a number of hectares"],
    ["areaHa", "", "Enter a value."],
    ["areaHa", "1.1234567", "Use at most 6 decimal places."],
    ["areaHa", "1e3", "Enter a number of hectares"],
    ["areaHa", "4.2 ha", "Enter a number of hectares"],
    ["areaHa", "100001", "Must be at most 100,000."],
    ["annualHoldingCostMyr", "-5", "Enter a number of ringgit"],
    ["annualHoldingCostMyr", "RM 100", "Enter a number of ringgit"],
    ["indicativeValueMyr", "12.345", "Use at most 2 decimal places."],
    ["indicativeValueMyr", "abc", "Enter a number of ringgit"],
    ["district", "   ", "Enter a value."],
    ["district", "Petaling\nJaya", "Remove line breaks"],
    ["district", "x".repeat(201), "Use at most 200 characters."],
    ["titleStatus", "Freehold\u0000", "Remove line breaks"],
    ["titleStatus", "y".repeat(201), "Use at most 200 characters."],
    ["ministry", "XYZ", "Choose a ministry from the list."],
    ["utilisation", "vacant", "Choose a utilisation from the list."],
  ] as const)("rejects %s = %j with the field's message", (field, value, message) => {
    expect(errorsOf(form({ [field]: value }))[field]).toContain(message);
  });

  it("accepts 200 characters, counting characters, not bytes", () => {
    const result = validateFactsEdit(form({ district: "é".repeat(200) }), SELANGOR.state);
    expect(result.ok).toBe(true);
  });

  it("needs both coordinates, or neither", () => {
    expect(errorsOf(form({ lat: "3.1", lng: "" })).location).toMatch(/both latitude and longitude/);
    expect(errorsOf(form({ lat: "", lng: "101.6" })).location).toMatch(/both latitude and longitude/);
  });

  it("allows one decimal place only, because locations are illustrative (§9.1)", () => {
    expect(errorsOf(form({ lat: "3.14", lng: "101.6" })).lat).toMatch(/one decimal place/);
    expect(errorsOf(form({ lat: "3.1", lng: "101.65" })).lng).toMatch(/one decimal place/);
  });

  it("rejects a point outside Malaysia, or outside the parcel's own state on the map", () => {
    expect(errorsOf(form({ lat: "9.0", lng: "101.6" })).lat).toMatch(/inside Malaysia/);
    expect(errorsOf(form({ lat: "3.1", lng: "120.0" })).lng).toMatch(/inside Malaysia/);
    expect(errorsOf(form({ lat: "3.1", lng: "abc" })).lng).toMatch(/Enter degrees/);
    // Johor Bahru, which is not in Selangor.
    expect(errorsOf(form({ lat: "1.5", lng: "103.7" })).location).toBe(
      "This point is outside Selangor on the state map. Choose a point inside the parcel's own state.",
    );
  });

  it.each([
    ["a missing version", { version: undefined }],
    ["a negative version", { version: -1 }],
    ["a fractional version", { version: 1.5 }],
    ["a version sent as text", { version: "3" }],
  ])("rejects %s", (_label, override) => {
    expect(errorsOf({ ...form(), ...override }).version).toMatch(/Reload the page/);
  });

  it("rejects a missing field, a field that is not text, and any field it does not know", () => {
    const missing: Record<string, unknown> = { ...form() };
    delete missing.district;
    expect(errorsOf(missing).district).toBe("Enter a value.");
    expect(errorsOf(form({ areaHa: 4.2 as unknown as string })).areaHa).toBe("Enter a value.");
    expect(errorsOf({ ...form(), state: "Johor" }).form).toMatch(/a field it should not/);
    expect(errorsOf({ ...form(), id: "DL-XXX-999" }).form).toMatch(/a field it should not/);
    expect(errorsOf(null).form).toMatch(/could not be read/);
    expect(errorsOf([]).form).toMatch(/could not be read/);
  });

  it("reports every bad field at once", () => {
    const errors = errorsOf(form({ district: "", areaHa: "0", ministry: "", lat: "3.14", lng: "101.6" }));
    expect(Object.keys(errors).sort()).toEqual(["areaHa", "district", "lat", "ministry"]);
  });
});

describe("validateParcelEdit", () => {
  const edited = (changes: Partial<Parcel>): Parcel => ({ ...structuredClone(SELANGOR), ...changes });

  it("accepts a change to the facts only", () => {
    const result = validateParcelEdit(SELANGOR, edited({ district: "Klang", titleStatus: null, location: null }));
    expect(result.ok).toBe(true);
  });

  it("accepts a snapshot whose keys are in another order, as jsonb returns them", () => {
    const reordered = JSON.parse(canonicalJson(edited({ district: "Klang" }))) as unknown;
    expect(validateParcelEdit(SELANGOR, reordered).ok).toBe(true);
  });

  it.each([
    ["the ID", { id: "DL-SEL-099" }, /parcel ID cannot change/],
    ["the state", { state: "Johor" }, /state cannot change/],
    ["the estimate marker", { estimateOf: "kl_idle_figure" as const }, /estimated lot cannot change|must be/],
    [
      "the evidence",
      { evidence: SELANGOR.evidence.map((e, i) => (i === 0 ? { ...e, description: "Changed (synthetic)" } : e)) },
      /Evidence cannot be changed here/,
    ],
    ["an option", { options: SELANGOR.options.slice(1) }, /Options, checks and ratings cannot be changed here/],
  ])("rejects a change to %s", (_label, changes, message) => {
    const result = validateParcelEdit(SELANGOR, edited(changes as Partial<Parcel>));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.join(" ")).toMatch(message);
  });

  it("rejects anything validateParcels() rejects", () => {
    const result = validateParcelEdit(SELANGOR, edited({ areaHa: -1 }));
    expect(!result.ok && result.errors).toEqual(["areaHa: must be a finite number greater than 0, got -1"]);
    expect(validateParcelEdit(SELANGOR, { ...edited({}), extra: 1 }).ok).toBe(false);
  });

  it("rejects a location that is not rounded to 0.1°, or is outside the state", () => {
    expect(validateParcelEdit(SELANGOR, edited({ location: { lat: 3.12, lng: 101.6 } })).ok).toBe(false);
    const outside = validateParcelEdit(SELANGOR, edited({ location: { lat: 1.5, lng: 103.7 } }));
    expect(!outside.ok && outside.errors).toEqual(["The location must be inside Selangor on the state map."]);
  });

  it("rejects any change to an estimated lot's facts (D25), but accepts it unchanged", () => {
    const changed = validateParcelEdit(ESTIMATED, { ...structuredClone(ESTIMATED), titleStatus: "Registered (synthetic)" });
    expect(!changed.ok && changed.errors.join(" ")).toMatch(/estimated lot's facts cannot be changed/);
    expect(validateParcelEdit(ESTIMATED, structuredClone(ESTIMATED)).ok).toBe(true);
  });

  it("keeps every seeded location valid, so revert and undo can always restore it", () => {
    for (const parcel of PARCELS) expect(validateParcelEdit(parcel, structuredClone(parcel)).ok, parcel.id).toBe(true);
  });
});

describe("describeFactChanges and changeSummary", () => {
  it("names each changed fact in form order, with Not recorded for null", () => {
    const after = { ...SELANGOR, areaHa: 4.25, titleStatus: null, annualHoldingCostMyr: 90000.5, location: null, utilisation: "underutilised" as const };
    expect(describeFactChanges(SELANGOR, after)).toEqual([
      "Area: 4.2 ha → 4.25 ha",
      "Utilisation: Idle → Underutilised",
      "Title status: Federal land, reserved for education (synthetic) → Not recorded",
      "Annual holding cost: RM 86,000 → RM 90,000.5",
      "Location: 3.1° N, 101.6° E → Not recorded",
    ]);
  });

  it("is empty when nothing changed, so the summary falls back", () => {
    expect(describeFactChanges(SELANGOR, structuredClone(SELANGOR))).toEqual([]);
    expect(changeSummary(SELANGOR, structuredClone(SELANGOR), NOTHING_CHANGED)).toBe(NOTHING_CHANGED);
    expect(changeSummary(SELANGOR, { ...SELANGOR, district: "Klang" }, NOTHING_CHANGED)).toBe("District: Petaling → Klang");
  });

  it("joins several changes with semicolons", () => {
    expect(changeSummary(SELANGOR, { ...SELANGOR, district: "Klang", ministry: "KKM" }, "")).toBe(
      "District: Petaling → Klang; Ministry: KPM → KKM",
    );
  });
});

describe("sameFacts, factsToForm and isInsideState", () => {
  it("compares facts only", () => {
    const withOtherOptions: Parcel = { ...SELANGOR, options: [] };
    expect(sameFacts(SELANGOR, withOtherOptions)).toBe(true);
    expect(sameFacts(SELANGOR, { ...SELANGOR, location: { lat: 3.1, lng: 101.7 } })).toBe(false);
  });

  it("fills the form with blanks for unknown facts", () => {
    expect(factsToForm(ESTIMATED)).toMatchObject({ titleStatus: "", annualHoldingCostMyr: "", indicativeValueMyr: "", lat: "", lng: "" });
  });

  it("finds a point inside its state, treats Selangor's holes as outside, and knows no other names", () => {
    expect(isInsideState("Selangor", 101.6, 3.1)).toBe(true);
    expect(isInsideState("W.P. Putrajaya", 101.7, 2.9)).toBe(true);
    // Kuala Lumpur is a hole in Selangor's outline.
    expect(isInsideState("Selangor", 101.7, 3.1)).toBe(false);
    expect(isInsideState("W.P. Kuala Lumpur", 101.7, 3.1)).toBe(true);
    expect(isInsideState("Atlantis", 101.6, 3.1)).toBe(false);
  });
});
