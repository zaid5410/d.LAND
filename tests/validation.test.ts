import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import {
  ACTION_TEXT_MAX,
  isIsoDate,
  MALAYSIA_BOUNDS,
  validateActionEdit,
  validateParcels,
  type ValidationIssue,
} from "@/lib/validation";
import { STATE_NAMES } from "@/lib/config/geography";
import { MINISTRY_CODES } from "@/lib/config/ministries";
import { makeCheck, makeEvidence, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";

// Ticket 4: validateParcels() and validateActionEdit() (ARCHITECTURE.md §9.4).
// One failing input per rule; each test also checks the issue points at the
// right field, so a rule cannot pass by accident through another rule.

/** Validates `parcels` and returns its errors (fails the test if it is valid). */
function errorsFor(parcels: unknown): ValidationIssue[] {
  const result = validateParcels(parcels);
  if (result.ok) throw new Error("expected the input to be invalid");
  return result.issues.filter((issue) => issue.severity === "error");
}

/** Expects exactly one error, at `path`, whose message matches `message`. */
function expectSingleError(parcels: unknown, path: string, message: RegExp): void {
  const errors = errorsFor(parcels);
  expect(errors, JSON.stringify(errors, null, 2)).toHaveLength(1);
  expect(errors[0]!.path).toBe(path);
  expect(errors[0]!.message).toMatch(message);
}

/** A parcel as plain JSON, so a test can put wrong types into it. */
function rawParcel(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...structuredClone(makeParcel()), ...overrides };
}

function rawOption(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...structuredClone(makeOption()), ...overrides };
}

describe("validateParcels: valid input", () => {
  it("accepts a minimal valid parcel and returns it unchanged, with no warnings", () => {
    const parcel = makeParcel();
    const result = validateParcels([parcel]);
    expect(result).toEqual({ ok: true, data: [parcel], warnings: [] });
  });

  it("accepts every listed state and federal territory and every listed ministry code", () => {
    const parcels = STATE_NAMES.map((state, i) =>
      makeParcel({ id: `DL-TST-${i}`, state, ministry: MINISTRY_CODES[i % MINISTRY_CODES.length] }),
    );
    expect(validateParcels(parcels)).toMatchObject({ ok: true, warnings: [] });
    const byMinistry = MINISTRY_CODES.map((ministry, i) => makeParcel({ id: `DL-MIN-${i}`, ministry }));
    expect(validateParcels(byMinistry)).toMatchObject({ ok: true, warnings: [] });
  });

  it("accepts an empty list", () => {
    expect(validateParcels([])).toEqual({ ok: true, data: [], warnings: [] });
  });

  it("accepts nulls for every fact that may be unknown", () => {
    const parcel = makeParcel({
      titleStatus: null,
      annualHoldingCostMyr: null,
      indicativeValueMyr: null,
      location: null,
      evidence: [makeEvidence({ asOf: null })],
      options: [
        makeOption({
          ratings: makeRatings(null),
          capitalCostMyr: null,
          annualNetCostMyr: null,
          leadAgency: null,
          reviewDate: null,
        }),
      ],
    });
    expect(validateParcels([parcel]).ok).toBe(true);
  });

  it("accepts a negative annual net cost (a net income)", () => {
    const parcel = makeParcel({ options: [makeOption({ annualNetCostMyr: -250_000 })] });
    expect(validateParcels([parcel]).ok).toBe(true);
  });

  it("accepts zero costs, ratings of 0 and 5, and a location on the bounding box edge", () => {
    const parcel = makeParcel({
      annualHoldingCostMyr: 0,
      indicativeValueMyr: 0,
      location: { lat: MALAYSIA_BOUNDS.minLat, lng: MALAYSIA_BOUNDS.maxLng },
      options: [
        makeOption({ capitalCostMyr: 0, ratings: makeRatings(0, { publicNeed: makeRating(5) }) }),
      ],
    });
    expect(validateParcels([parcel]).ok).toBe(true);
  });

  it("accepts an empty reason on a pass or unknown check, and a not_applicable check with a reason", () => {
    const parcel = makeParcel({
      options: [
        makeOption({
          checks: [
            makeCheck({ status: "pass", reason: "" }),
            makeCheck({ status: "unknown", reason: "" }),
            makeCheck({ status: "not_applicable", reason: "No heritage listing applies" }),
          ],
        }),
      ],
    });
    expect(validateParcels([parcel]).ok).toBe(true);
  });

  it("allows the same option and evidence IDs on different parcels", () => {
    const parcels = [makeParcel({ id: "DL-TST-001" }), makeParcel({ id: "DL-TST-002" })];
    expect(validateParcels(parcels).ok).toBe(true);
  });

  it("the real data/parcels.json passes with no issues and no warnings", () => {
    const result = validateParcels(parcelsJson);
    expect(result.ok ? result.warnings : result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

describe("validateParcels: one failing input per rule", () => {
  it("rejects input that is not an array", () => {
    expectSingleError({ parcels: [] }, "parcels", /must be an array/);
  });

  it("rejects duplicate parcel IDs", () => {
    expectSingleError(
      [makeParcel(), makeParcel()],
      "parcels[1].id",
      /duplicate parcel ID "DL-TST-001".*first used at parcels\[0\]\.id/,
    );
  });

  it("rejects duplicate option IDs within a parcel", () => {
    const parcel = makeParcel({ options: [makeOption(), makeOption({ pathway: "repurpose" })] });
    expectSingleError([parcel], "parcels[0].options[1].id", /duplicate option ID "OPT-RETAIN"/);
  });

  it("rejects duplicate evidence IDs within a parcel", () => {
    const parcel = makeParcel({ evidence: [makeEvidence(), makeEvidence()] });
    expectSingleError([parcel], "parcels[0].evidence[1].id", /duplicate evidence ID "EV-TEST-1"/);
  });

  it("rejects an invalid utilisation", () => {
    expectSingleError([rawParcel({ utilisation: "vacant" })], "parcels[0].utilisation", /must be one of/);
  });

  it("rejects an invalid pathway", () => {
    const parcel = rawParcel({ options: [rawOption(), rawOption({ id: "OPT-X", pathway: "sell" })] });
    expectSingleError([parcel], "parcels[0].options[1].pathway", /must be one of/);
  });

  it("rejects further_review as an input pathway", () => {
    const parcel = rawParcel({ options: [rawOption(), rawOption({ id: "OPT-X", pathway: "further_review" })] });
    expectSingleError([parcel], "parcels[0].options[1].pathway", /engine outcome, not an option/);
  });

  it("rejects an invalid check status", () => {
    const parcel = rawParcel({
      options: [rawOption({ checks: [{ ...makeCheck(), status: "approved" }] })],
    });
    expectSingleError([parcel], "parcels[0].options[0].checks[0].status", /must be one of/);
  });

  it("rejects an invalid funding status", () => {
    const parcel = rawParcel({ options: [rawOption({ fundingStatus: "funded" })] });
    expectSingleError([parcel], "parcels[0].options[0].fundingStatus", /must be one of/);
  });

  it.each([
    ["negative", -1],
    ["zero", 0],
    ["infinite", Infinity],
    ["not a number", NaN],
    ["null", null],
    ["text", "4.2"],
  ])("rejects an area that is %s", (_label, areaHa) => {
    expectSingleError([rawParcel({ areaHa })], "parcels[0].areaHa", /greater than 0/);
  });

  it.each([
    ["annualHoldingCostMyr", "parcels[0].annualHoldingCostMyr"],
    ["indicativeValueMyr", "parcels[0].indicativeValueMyr"],
  ])("rejects a negative %s", (field, path) => {
    expectSingleError([rawParcel({ [field]: -1 })], path, /must not be negative/);
  });

  it("rejects a negative capital cost", () => {
    const parcel = makeParcel({ options: [makeOption({ capitalCostMyr: -5 })] });
    expectSingleError([parcel], "parcels[0].options[0].capitalCostMyr", /must not be negative/);
  });

  it("rejects a non-finite annual net cost", () => {
    const parcel = makeParcel({ options: [makeOption({ annualNetCostMyr: -Infinity })] });
    expectSingleError([parcel], "parcels[0].options[0].annualNetCostMyr", /finite number/);
  });

  it.each([
    ["6", 6],
    ["-1", -1],
    ["2.5", 2.5],
    ['"3"', "3"],
  ])("rejects a rating of %s", (_label, value) => {
    const option = rawOption();
    (option.ratings as Record<string, Record<string, unknown>>).fiscalValue!.value = value;
    expectSingleError(
      [rawParcel({ options: [option] })],
      "parcels[0].options[0].ratings.fiscalValue.value",
      /whole number from 0 to 5/,
    );
  });

  it("rejects a missing dimension", () => {
    const ratings: Record<string, unknown> = makeRatings(3);
    delete ratings.sustainability;
    const parcel = rawParcel({ options: [rawOption({ ratings })] });
    expectSingleError([parcel], "parcels[0].options[0].ratings.sustainability", /is required/);
  });

  it("rejects an unknown dimension", () => {
    const ratings = { ...makeRatings(3), heritage: makeRating(4) };
    const parcel = rawParcel({ options: [rawOption({ ratings })] });
    expectSingleError([parcel], "parcels[0].options[0].ratings.heritage", /not a known field/);
  });

  it("rejects a dangling evidence ID on a check", () => {
    const parcel = makeParcel({
      options: [makeOption({ checks: [makeCheck({ evidenceIds: ["EV-MISSING"] })] })],
    });
    expectSingleError(
      [parcel],
      "parcels[0].options[0].checks[0].evidenceIds[0]",
      /"EV-MISSING", which is not on this parcel/,
    );
  });

  it("rejects a rating that cites evidence from another parcel", () => {
    // EV-OTHER exists, but only on the second parcel.
    const other = makeParcel({ id: "DL-TST-002", evidence: [makeEvidence(), makeEvidence({ id: "EV-OTHER" })] });
    const parcel = makeParcel({
      options: [makeOption({ ratings: makeRatings(3, { readiness: makeRating(3, { evidenceIds: ["EV-OTHER"] }) }) })],
    });
    expectSingleError(
      [parcel, other],
      "parcels[0].options[0].ratings.readiness.evidenceIds[0]",
      /"EV-OTHER", which is not on this parcel/,
    );
  });

  it("rejects the same evidence ID listed twice on one check", () => {
    const parcel = makeParcel({
      options: [makeOption({ checks: [makeCheck({ evidenceIds: ["EV-TEST-1", "EV-TEST-1"] })] })],
    });
    expectSingleError([parcel], "parcels[0].options[0].checks[0].evidenceIds[1]", /more than once/);
  });

  it.each([
    ["not a date", "soon"],
    ["31 February", "2026-02-31"],
    ["29 February in a non-leap year", "2027-02-29"],
    ["month 13", "2026-13-01"],
    ["day 0", "2026-01-00"],
    ["a timestamp", "2026-12-02T00:00:00Z"],
    ["a UK-style date", "02/12/2026"],
    ["a number", 20261202],
  ])("rejects an evidence asOf that is %s", (_label, asOf) => {
    const parcel = rawParcel({ evidence: [{ ...makeEvidence(), asOf }] });
    expectSingleError([parcel], "parcels[0].evidence[0].asOf", /calendar date written YYYY-MM-DD/);
  });

  it("rejects an invalid option reviewDate", () => {
    const parcel = makeParcel({ options: [makeOption({ reviewDate: "2026-06-31" })] });
    expectSingleError([parcel], "parcels[0].options[0].reviewDate", /calendar date/);
  });

  it.each(["fail", "not_applicable"] as const)("rejects a %s check with no reason", (status) => {
    const parcel = makeParcel({ options: [makeOption({ checks: [makeCheck({ status, reason: "   " })] })] });
    expectSingleError([parcel], "parcels[0].options[0].checks[0].reason", new RegExp(`must explain why.*"${status}"`));
  });

  it.each([
    ["latitude north of Malaysia", { lat: 7.5, lng: 101 }, "lat"],
    ["latitude south of Malaysia", { lat: 0.7, lng: 101 }, "lat"],
    ["longitude west of Malaysia", { lat: 3, lng: 99.5 }, "lng"],
    ["longitude east of Malaysia", { lat: 3, lng: 119.4 }, "lng"],
  ])("rejects a location with a %s", (_label, location, key) => {
    expectSingleError([rawParcel({ location })], `parcels[0].location.${key}`, /outside Malaysia/);
  });

  it("rejects a location with only one coordinate", () => {
    expectSingleError([rawParcel({ location: { lat: 3 } })], "parcels[0].location.lng", /is required/);
  });

  it("rejects a non-synthetic evidence record", () => {
    const parcel = rawParcel({ evidence: [{ ...makeEvidence(), synthetic: false }] });
    expectSingleError([parcel], "parcels[0].evidence[0].synthetic", /must be true/);
  });

  it("rejects evidence with no synthetic field", () => {
    const evidence: Record<string, unknown> = { ...makeEvidence() };
    delete evidence.synthetic;
    expectSingleError([rawParcel({ evidence: [evidence] })], "parcels[0].evidence[0].synthetic", /is required/);
  });

  it("rejects an unknown field (a typo is not ignored)", () => {
    const parcel = rawParcel({ areaHA: 4.2 });
    expectSingleError([parcel], "parcels[0].areaHA", /not a known field/);
  });

  it("rejects a missing required field", () => {
    const parcel = rawParcel();
    delete parcel.ministry;
    expectSingleError([parcel], "parcels[0].ministry", /is required/);
  });

  it("rejects empty text where a value is required", () => {
    expectSingleError([rawParcel({ state: "  " })], "parcels[0].state", /must not be empty/);
  });

  it("rejects a state that is not one of the 16 states and federal territories", () => {
    expectSingleError([rawParcel({ state: "Singapore" })], "parcels[0].state", /one of the 16 states and federal territories/);
    // Spelling and case must match the list exactly.
    expectSingleError([rawParcel({ state: "Kuala Lumpur" })], "parcels[0].state", /got "Kuala Lumpur"/);
    expectSingleError([rawParcel({ state: "selangor" })], "parcels[0].state", /got "selangor"/);
  });

  it("rejects a ministry code that is not listed in lib/config/ministries.ts", () => {
    expectSingleError([rawParcel({ ministry: "XYZ" })], "parcels[0].ministry", /ministry code listed in lib\/config\/ministries\.ts/);
    expectSingleError([rawParcel({ ministry: "kpm" })], "parcels[0].ministry", /got "kpm"/);
    expectSingleError([rawParcel({ ministry: "Ministry of Education" })], "parcels[0].ministry", /got "Ministry of Education"/);
  });

  it("rejects a non-text state or ministry once, as a type error", () => {
    expectSingleError([rawParcel({ state: 7 })], "parcels[0].state", /must be text/);
    expectSingleError([rawParcel({ ministry: null })], "parcels[0].ministry", /must be text/);
  });

  it("rejects an empty string standing in for an unknown title", () => {
    expectSingleError([rawParcel({ titleStatus: "" })], "parcels[0].titleStatus", /use null/);
  });

  it("rejects an empty entry in a text list", () => {
    const parcel = makeParcel({ options: [makeOption({ risks: ["Flooding", ""] })] });
    expectSingleError([parcel], "parcels[0].options[0].risks[1]", /must not be empty/);
  });

  it.each([
    ["a required text field", rawParcel({ district: "Petaling\u0000" }), "parcels[0].district"],
    ["a nullable text field", rawParcel({ titleStatus: "Federal\u0000 land" }), "parcels[0].titleStatus"],
    ["a parcel ID", rawParcel({ id: "DL-TST-\u0000001" }), "parcels[0].id"],
    [
      "a check reason, which may otherwise be empty",
      rawParcel({ options: [rawOption({ checks: [{ ...makeCheck(), reason: "\u0000" }] })] }),
      "parcels[0].options[0].checks[0].reason",
    ],
    [
      "a text list entry",
      rawParcel({ options: [rawOption({ risks: ["Flooding\u0000"] })] }),
      "parcels[0].options[0].risks[0]",
    ],
  ])("rejects a NUL character in %s (the database cannot store it)", (_label, parcel, path) => {
    expectSingleError([parcel], path, /NUL character/);
  });

  it("rejects a NUL character in an evidence ID and does not also report references to it as dangling", () => {
    const parcel = makeParcel({
      evidence: [makeEvidence(), makeEvidence({ id: "EV-\u0000" })],
    });
    expectSingleError([parcel], "parcels[0].evidence[1].id", /NUL character/);
  });

  it("reports every error in one pass, in document order", () => {
    const parcel = rawParcel({ areaHa: -1, utilisation: "vacant" });
    const errors = errorsFor([parcel, makeParcel()]);
    expect(errors.map((e) => e.path)).toEqual(["parcels[0].areaHa", "parcels[0].utilisation", "parcels[1].id"]);
  });
});

describe("validateParcels: warnings", () => {
  it("warns, but does not fail, when a parcel has no retain option", () => {
    const parcel = makeParcel({ options: [makeOption({ id: "OPT-REPURPOSE", pathway: "repurpose" })] });
    const result = validateParcels([parcel]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toEqual([
      { path: "parcels[0].options", message: expect.stringMatching(/no retain option/), severity: "warning" },
    ]);
  });

  it("lists warnings alongside errors when the data is invalid", () => {
    const parcel = makeParcel({ areaHa: 0, options: [] });
    const result = validateParcels([parcel]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((i) => i.severity)).toEqual(["error", "warning"]);
  });
});

describe("isIsoDate", () => {
  it("accepts real calendar dates, including 29 February in leap years", () => {
    for (const date of ["2026-12-02", "2024-02-29", "2000-02-29", "2026-01-31"]) {
      expect(isIsoDate(date), date).toBe(true);
    }
  });

  it("rejects 29 February in century years that are not leap years", () => {
    expect(isIsoDate("1900-02-29")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

const PARCEL_IDS = ["DL-SEL-001", "DL-WPK-002"];

function validEdit(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    parcelId: "DL-SEL-001",
    responsibleAgency: "Ministry of Education (synthetic)",
    nextAction: "Arrange a site meeting with the district office",
    approvalStatus: "in_consultation",
    dueDate: "2027-03-31",
    reviewTrigger: "Consultation responses received",
    version: 0,
    ...overrides,
  };
}

/** Validates an edit and returns its field errors (fails the test if it is valid). */
function editErrors(input: unknown) {
  const result = validateActionEdit(input, PARCEL_IDS);
  if (result.ok) throw new Error("expected the edit to be invalid");
  return result.errors;
}

describe("validateActionEdit", () => {
  it("accepts a valid edit and returns it", () => {
    expect(validateActionEdit(validEdit(), PARCEL_IDS)).toEqual({ ok: true, data: validEdit() });
  });

  it("accepts a Set of known parcel IDs", () => {
    expect(validateActionEdit(validEdit(), new Set(PARCEL_IDS)).ok).toBe(true);
  });

  it("accepts every allowed approval status", () => {
    for (const approvalStatus of ["not_started", "in_consultation", "pending_approval", "on_hold"]) {
      expect(validateActionEdit(validEdit({ approvalStatus }), PARCEL_IDS).ok, approvalStatus).toBe(true);
    }
  });

  it("trims text and treats a blank due date as no due date", () => {
    const result = validateActionEdit(
      validEdit({ nextAction: "  Arrange a site meeting  ", dueDate: "  " }),
      PARCEL_IDS,
    );
    expect(result).toEqual({
      ok: true,
      data: validEdit({ nextAction: "Arrange a site meeting", dueDate: null }),
    });
  });

  it("accepts a null due date", () => {
    expect(validateActionEdit(validEdit({ dueDate: null }), PARCEL_IDS).ok).toBe(true);
  });

  it("accepts text of exactly the maximum length, counting characters not bytes", () => {
    const atLimit = "é".repeat(ACTION_TEXT_MAX - 1) + "🌳";
    expect(validateActionEdit(validEdit({ nextAction: atLimit }), PARCEL_IDS).ok).toBe(true);
  });

  it("rejects a parcel that does not exist", () => {
    expect(editErrors(validEdit({ parcelId: "DL-XXX-999" }))).toEqual({
      parcelId: expect.stringMatching(/does not exist/),
    });
  });

  it("rejects an approved status (there is no approved value)", () => {
    expect(editErrors(validEdit({ approvalStatus: "approved" }))).toEqual({
      approvalStatus: "Choose one of: Not started, In consultation, Pending approval, On hold.",
    });
  });

  it.each(["2027-02-30", "31/03/2027", "tomorrow", 20270331])("rejects the due date %s", (dueDate) => {
    expect(editErrors(validEdit({ dueDate }))).toEqual({ dueDate: expect.stringMatching(/real date/) });
  });

  it("rejects a missing due date field", () => {
    const edit = validEdit();
    delete edit.dueDate;
    expect(editErrors(edit)).toEqual({ dueDate: expect.stringMatching(/real date/) });
  });

  it.each(["responsibleAgency", "nextAction", "reviewTrigger"])("rejects over-long %s", (field) => {
    const tooLong = "x".repeat(ACTION_TEXT_MAX + 1);
    expect(editErrors(validEdit({ [field]: tooLong }))).toEqual({
      [field]: expect.stringMatching(/500 characters or fewer \(it has 501\)/),
    });
  });

  it.each(["responsibleAgency", "nextAction", "reviewTrigger"])("rejects a NUL character in %s", (field) => {
    expect(editErrors(validEdit({ [field]: "Site\u0000 visit" }))).toEqual({
      [field]: expect.stringMatching(/cannot be saved/),
    });
  });

  it("checks the length after trimming", () => {
    const padded = `  ${"x".repeat(ACTION_TEXT_MAX)}  `;
    expect(validateActionEdit(validEdit({ reviewTrigger: padded }), PARCEL_IDS).ok).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["not text", 42],
    ["null", null],
  ])("rejects a text field that is %s", (_label, value) => {
    expect(editErrors(validEdit({ responsibleAgency: value }))).toEqual({
      responsibleAgency: "Responsible agency is required.",
    });
  });

  it.each([
    ["negative", -1],
    ["fractional", 1.5],
    ["text", "3"],
    ["missing", undefined],
  ])("rejects a version that is %s", (_label, version) => {
    expect(editErrors(validEdit({ version }))).toHaveProperty("version");
  });

  it("rejects unknown fields", () => {
    expect(editErrors(validEdit({ approved: true }))).toEqual({
      form: expect.stringMatching(/does not accept: approved/),
    });
  });

  it("rejects input that is not an object", () => {
    for (const input of [null, "edit", [validEdit()]]) {
      expect(editErrors(input)).toEqual({ form: expect.stringMatching(/could not be read/) });
    }
  });

  it("returns an error for every bad field at once", () => {
    const errors = editErrors(
      validEdit({ parcelId: "nope", nextAction: "", approvalStatus: "approved", dueDate: "x" }),
    );
    expect(Object.keys(errors).sort()).toEqual(["approvalStatus", "dueDate", "nextAction", "parcelId"]);
  });

  it("does not mutate its input", () => {
    const input = Object.freeze(validEdit({ nextAction: "  padded  " }));
    expect(() => validateActionEdit(input, PARCEL_IDS)).not.toThrow();
    expect(input.nextAction).toBe("  padded  ");
  });
});

// Ticket 36 (D25): an estimated lot is built from a learning figure's totals
// only, so it is idle, has no location and no district.
describe("validateParcels: estimated lots", () => {
  function estimatedLot(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return rawParcel({
      utilisation: "idle",
      district: "Not recorded",
      location: null,
      estimateOf: "kl_idle_figure",
      ...overrides,
    });
  }

  it("accepts an estimated lot from either figure, and a parcel without estimateOf", () => {
    expect(validateParcels([estimatedLot()]).ok).toBe(true);
    expect(validateParcels([estimatedLot({ estimateOf: "ptp_idle_figure" })]).ok).toBe(true);
    expect(validateParcels([rawParcel()]).ok).toBe(true);
  });

  it("rejects an unknown estimate source", () => {
    expectSingleError([estimatedLot({ estimateOf: "myland_list" })], "parcels[0].estimateOf", /must be one of/);
    expectSingleError([estimatedLot({ estimateOf: null })], "parcels[0].estimateOf", /must be one of/);
  });

  it("rejects an estimated lot with a location", () => {
    expectSingleError([estimatedLot({ location: { lat: 3.1, lng: 101.7 } })], "parcels[0].location", /must be null on an estimated lot/);
  });

  it("rejects an estimated lot with a district", () => {
    expectSingleError([estimatedLot({ district: "Kepong" })], "parcels[0].district", /must be "Not recorded" on an estimated lot/);
  });

  it("rejects an estimated lot that is not idle", () => {
    expectSingleError([estimatedLot({ utilisation: "underutilised" })], "parcels[0].utilisation", /must be "idle" on an estimated lot/);
  });

  it("still rejects any other unknown field", () => {
    expectSingleError([estimatedLot({ lotNumber: "12345" })], "parcels[0].lotNumber", /is not a known field/);
  });
});
