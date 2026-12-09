import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import {
  applyLandReport,
  CITATIONS_MAX,
  citationKey,
  emptyReportForm,
  isLandReport,
  landReportSummary,
  malaysianToday,
  reportStatus,
  validateLandReport,
  type CitableDocument,
  type LandReport,
  type LandReportInput,
} from "@/lib/land-report";
import { buildAssessmentView } from "@/lib/assessment";
import { EVIDENCE_MAX, GATE1_CRITERIA, sameParcel, validateParcelEdit } from "@/lib/parcel-edit";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";

// Ticket 43: land reports that update a parcel's Gate 1 checks, citing its
// documents as evidence (ARCHITECTURE.md §10.9, D29).

const validated = validateParcels(parcelsJson);
if (!validated.ok) throw new Error("data/parcels.json is invalid");
const PARCEL: Parcel = structuredClone(validated.data.find((p) => p.options.length >= 2 && p.estimateOf === undefined)!);
const [OPTION_A, OPTION_B] = PARCEL.options.map((o) => o.id) as [string, string];

const DOC_1 = "11111111-1111-4111-8111-111111111111";
const DOC_2 = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const CITABLE: CitableDocument[] = [
  { id: DOC_1, title: "Site visit photo", kind: "photo", versions: [2, 1] },
  { id: DOC_2, title: "Title search", kind: "title_search", versions: [1] },
];
const TODAY = "2026-12-09";

const OWNERSHIP = GATE1_CRITERIA.indexOf("Ownership");
const PLANNING = GATE1_CRITERIA.indexOf("Planning restrictions");

/** A valid report: Ownership passes on option A, citing version 2 of the photo. */
function input(overrides: Partial<LandReportInput> = {}): LandReportInput {
  const form = emptyReportForm();
  form.findings[OWNERSHIP] = { status: "pass", reason: "Registered owner confirmed on site", citations: [citationKey(DOC_1, 2)] };
  return { ...form, inspectionDate: "2026-12-08", options: [OPTION_A], version: 3, ...overrides };
}

function withFinding(i: number, finding: { status: string; reason: string; citations: string[] }): LandReportInput {
  const base = input();
  base.findings[i] = finding;
  return base;
}

function errorsOf(value: unknown, parcel: Parcel = PARCEL): Record<string, string> {
  const result = validateLandReport(value, parcel, CITABLE, TODAY);
  if (result.ok) throw new Error("expected the report to be refused");
  return result.errors;
}

function reportOf(value: unknown = input()): LandReport {
  const result = validateLandReport(value, PARCEL, CITABLE, TODAY);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.data.report;
}

describe("validateLandReport", () => {
  it("accepts a report with one finding on one option, trimming the reason", () => {
    const result = validateLandReport(
      withFinding(OWNERSHIP, { status: "pass", reason: "  Owner confirmed  ", citations: [citationKey(DOC_1, 2)] }),
      PARCEL,
      CITABLE,
      TODAY,
    );
    expect(result).toEqual({
      ok: true,
      data: {
        version: 3,
        report: {
          inspectionDate: "2026-12-08",
          optionIds: [OPTION_A],
          findings: [
            {
              criterion: "Ownership",
              status: "pass",
              reason: "Owner confirmed",
              citations: [{ documentId: DOC_1, version: 2, title: "Site visit photo", kind: "photo" }],
            },
          ],
        },
      },
    });
  });

  it("keeps only criteria given a status, in criterion order, and the options in the parcel's order", () => {
    const value = input({ options: [OPTION_B, OPTION_A] });
    value.findings[PLANNING] = { status: "unknown", reason: "Zoning plan not yet received", citations: [] };
    value.findings[1] = { status: "", reason: "typed then left at No change", citations: [citationKey(OTHER, 1)] };
    const report = reportOf(value);
    expect(report.optionIds).toEqual([OPTION_A, OPTION_B]);
    expect(report.findings.map((f) => f.criterion)).toEqual(["Ownership", "Planning restrictions"]);
  });

  it("accepts today's date and the earliest allowed date", () => {
    expect(validateLandReport(input({ inspectionDate: TODAY }), PARCEL, CITABLE, TODAY).ok).toBe(true);
    expect(validateLandReport(input({ inspectionDate: "2000-01-01" }), PARCEL, CITABLE, TODAY).ok).toBe(true);
  });

  it("refuses a report with no finding", () => {
    expect(errorsOf({ ...emptyReportForm(), inspectionDate: "2026-12-08", options: [OPTION_A], version: 1 })).toEqual({
      findings: "Give a finding for at least one criterion.",
    });
  });

  it("refuses no option, an unknown option and a repeated one", () => {
    expect(errorsOf(input({ options: [] })).options).toMatch(/at least one option/);
    expect(errorsOf(input({ options: ["DL-NOPE-1"] })).options).toMatch(/no longer has/);
    expect(errorsOf(input({ options: [OPTION_A, OPTION_A] })).options).toMatch(/at most once/);
  });

  it.each([
    ["", /Enter the date/],
    ["2026-02-30", /real date/],
    ["8/12/2026", /real date/],
    ["2026-12-10", /after today/],
    ["1999-12-31", /before 1 Jan 2000/],
  ])("refuses the inspection date %j", (date, message) => {
    expect(errorsOf(input({ inspectionDate: date })).inspectionDate).toMatch(message);
  });

  it("refuses a blank, over-long or control-character reason", () => {
    const at = `findings.${OWNERSHIP}.reason`;
    const finding = (reason: string) => withFinding(OWNERSHIP, { status: "pass", reason, citations: [citationKey(DOC_1, 1)] });
    expect(errorsOf(finding("   "))[at]).toMatch(/Give the reason for “Pass”/);
    expect(errorsOf(finding("x".repeat(501)))[at]).toMatch(/at most 500/);
    expect(errorsOf(finding("line\nbreak"))[at]).toMatch(/control characters/);
    expect(errorsOf(finding("C1\u0085char"))[at]).toMatch(/control characters/);
  });

  it("needs a Pass or Fail to cite a document, but not an Unknown or Not applicable", () => {
    const at = `findings.${OWNERSHIP}.citations`;
    expect(errorsOf(withFinding(OWNERSHIP, { status: "pass", reason: "r", citations: [] }))[at]).toMatch(/“Pass” must cite/);
    expect(errorsOf(withFinding(OWNERSHIP, { status: "fail", reason: "r", citations: [] }))[at]).toMatch(/“Fail” must cite/);
    for (const status of ["unknown", "not_applicable"]) {
      expect(validateLandReport(withFinding(OWNERSHIP, { status, reason: "r", citations: [] }), PARCEL, CITABLE, TODAY).ok).toBe(true);
    }
  });

  it("refuses citing another document, a missing version, or an archived document (left out of citable)", () => {
    const at = `findings.${OWNERSHIP}.citations`;
    for (const key of [citationKey(OTHER, 1), citationKey(DOC_2, 2), "not-a-key", `${DOC_1}:0`]) {
      expect(errorsOf(withFinding(OWNERSHIP, { status: "pass", reason: "r", citations: [key] }))[at]).toMatch(/not on this parcel/);
    }
  });

  it("refuses a repeated citation and more than the most citations", () => {
    const at = `findings.${OWNERSHIP}.citations`;
    const twice = [citationKey(DOC_1, 1), citationKey(DOC_1, 1)];
    expect(errorsOf(withFinding(OWNERSHIP, { status: "pass", reason: "r", citations: twice }))[at]).toMatch(/at most once/);
    const many = Array.from({ length: CITATIONS_MAX + 1 }, (_, i) => `${DOC_1.slice(0, -2)}${String(i).padStart(2, "0")}:1`);
    expect(errorsOf(withFinding(OWNERSHIP, { status: "pass", reason: "r", citations: many }))[at]).toMatch(/at most 10/);
  });

  it("refuses an unknown status", () => {
    expect(errorsOf(withFinding(OWNERSHIP, { status: "maybe", reason: "r", citations: [] }))[`findings.${OWNERSHIP}.status`]).toMatch(
      /Choose a status/,
    );
  });

  it("refuses a stale or missing version, and a form of the wrong shape", () => {
    expect(errorsOf(input({ version: -1 })).version).toMatch(/out of date/);
    expect(errorsOf({ ...input(), extra: 1 })).toEqual({ form: expect.stringMatching(/could not be read/) });
    expect(errorsOf({ ...input(), findings: [] })).toEqual({ form: expect.stringMatching(/could not be read/) });
    expect(errorsOf(null)).toEqual({ form: expect.stringMatching(/could not be read/) });
  });

  it("refuses a report that would take the parcel past the most evidence items", () => {
    const full: Parcel = {
      ...PARCEL,
      evidence: [
        ...PARCEL.evidence,
        ...Array.from({ length: EVIDENCE_MAX - PARCEL.evidence.length }, (_, i) => ({
          id: `E${100 + i}`,
          description: "Filler",
          source: "Filler",
          asOf: null,
          synthetic: true as const,
        })),
      ],
    };
    expect(errorsOf(input(), full).form).toMatch(/past 30/);
    // Citing a version the parcel already has evidence for adds nothing, so it is allowed.
    full.evidence[full.evidence.length - 1] = { ...full.evidence.at(-1)!, documentId: DOC_1, documentVersion: 2 };
    expect(validateLandReport(input(), full, CITABLE, TODAY).ok).toBe(true);
  });
});

describe("applyLandReport", () => {
  it("replaces only the chosen options' checks for the criteria with findings", () => {
    const report = reportOf();
    const after = applyLandReport(PARCEL, report);
    const ownership = after.options[0]!.checks.find((c) => c.criterion === "Ownership")!;
    const newId = after.evidence.at(-1)!.id;
    expect(ownership).toEqual({ criterion: "Ownership", status: "pass", reason: "Registered owner confirmed on site", evidenceIds: [newId] });
    // Other criteria on option A, and every check on option B, are unchanged.
    after.options[0]!.checks.forEach((c, i) => {
      if (c.criterion !== "Ownership") expect(c).toEqual(PARCEL.options[0]!.checks[i]);
    });
    expect(after.options[1]).toEqual(PARCEL.options[1]);
    // Ratings, costs and facts are untouched.
    expect(after.options[0]!.ratings).toEqual(PARCEL.options[0]!.ratings);
    expect(after.options[0]!.capitalCostMyr).toBe(PARCEL.options[0]!.capitalCostMyr);
    expect({ ...after, evidence: [], options: [] }).toEqual({ ...PARCEL, evidence: [], options: [] });
  });

  it("adds one evidence item per cited version, with the next ID, description, source and date", () => {
    const value = input();
    value.findings[PLANNING] = { status: "fail", reason: "Zoned for agriculture", citations: [citationKey(DOC_2, 1), citationKey(DOC_1, 2)] };
    const after = applyLandReport(PARCEL, reportOf(value));
    const added = after.evidence.slice(PARCEL.evidence.length);
    const max = Math.max(...PARCEL.evidence.map((e) => Number(/^E(\d+)$/.exec(e.id)?.[1] ?? 0)));
    expect(added).toEqual([
      {
        id: `E${max + 1}`,
        description: "“Site visit photo”, version 2 (photo)",
        source: "Land report, inspection of 8 Dec 2026",
        asOf: "2026-12-08",
        synthetic: true,
        documentId: DOC_1,
        documentVersion: 2,
      },
      {
        id: `E${max + 2}`,
        description: "“Title search”, version 1 (title search)",
        source: "Land report, inspection of 8 Dec 2026",
        asOf: "2026-12-08",
        synthetic: true,
        documentId: DOC_2,
        documentVersion: 1,
      },
    ]);
    const planning = after.options[0]!.checks.find((c) => c.criterion === "Planning restrictions")!;
    expect(planning.evidenceIds).toEqual([`E${max + 2}`, `E${max + 1}`]);
  });

  it("reuses the parcel's evidence item for a version it already cites", () => {
    const linked: Parcel = {
      ...PARCEL,
      evidence: PARCEL.evidence.map((e, i) => (i === 0 ? { ...e, documentId: DOC_1, documentVersion: 2 } : e)),
    };
    const result = validateLandReport(input(), linked, CITABLE, TODAY);
    if (!result.ok) throw new Error("expected ok");
    const after = applyLandReport(linked, result.data.report);
    expect(after.evidence).toEqual(linked.evidence);
    expect(after.options[0]!.checks.find((c) => c.criterion === "Ownership")!.evidenceIds).toEqual([linked.evidence[0]!.id]);
  });

  it("gives a draft the edit rules accept, and one that differs from the parcel", () => {
    const after = applyLandReport(PARCEL, reportOf());
    expect(validateParcelEdit(PARCEL, after).ok).toBe(true);
    expect(sameParcel(PARCEL, after)).toBe(false);
  });
});

describe("validateParcels and the document link", () => {
  const base = { id: "E1", description: "d", source: "s", asOf: null, synthetic: true };
  const parcelWith = (evidence: Record<string, unknown>) => [{ ...PARCEL, evidence: [...PARCEL.evidence, { ...evidence, id: "E999" }] }];

  it("accepts an item with both document fields or neither", () => {
    expect(validateParcels(parcelWith(base)).ok).toBe(true);
    expect(validateParcels(parcelWith({ ...base, documentId: DOC_1, documentVersion: 3 })).ok).toBe(true);
  });

  it("refuses one without the other, a bad ID and a version out of range", () => {
    for (const bad of [
      { ...base, documentId: DOC_1 },
      { ...base, documentVersion: 1 },
      { ...base, documentId: "doc-1", documentVersion: 1 },
      { ...base, documentId: DOC_1, documentVersion: 0 },
      { ...base, documentId: DOC_1, documentVersion: 11 },
      { ...base, documentId: DOC_1, documentVersion: 1.5 },
    ]) {
      expect(validateParcels(parcelWith(bad)).ok).toBe(false);
    }
  });
});

describe("landReportSummary", () => {
  it("names each finding, the number of options and of cited versions", () => {
    const value = input({ options: [OPTION_A, OPTION_B] });
    value.findings[PLANNING] = { status: "fail", reason: "Zoned for agriculture", citations: [citationKey(DOC_2, 1), citationKey(DOC_1, 2)] };
    expect(landReportSummary(reportOf(value))).toBe(
      "Land report, inspection of 8 Dec 2026: Ownership: Pass; Planning restrictions: Fail; on 2 options; cites 2 document versions",
    );
  });

  it("says when a report cites nothing, and uses the singular", () => {
    const value = withFinding(OWNERSHIP, { status: "unknown", reason: "Owner not found", citations: [] });
    expect(landReportSummary(reportOf(value))).toBe("Land report, inspection of 8 Dec 2026: Ownership: Unknown; on 1 option; cites no documents");
    expect(landReportSummary(reportOf())).toMatch(/cites 1 document version$/);
  });
});

describe("reportStatus", () => {
  const undo = (id: string, undoes: string, changedBy: string | null = "Admin") => ({ id, undoes, changedBy, changedAt: `2026-12-09T0${id}:00:00Z` });

  it("is in effect with no undo", () => {
    expect(reportStatus("5", [undo("4", "3")])).toEqual({ state: "in_effect" });
  });

  it("is undone, with who and when, after an undo of its entry", () => {
    expect(reportStatus("5", [undo("6", "5", "Aminah")])).toEqual({ state: "undone", by: "Aminah", at: "2026-12-09T06:00:00Z" });
    expect(reportStatus("5", [undo("6", "5", null)])).toEqual({ state: "undone", by: null, at: "2026-12-09T06:00:00Z" });
  });

  it("is in effect again when the undo is undone, and undone again after a third undo", () => {
    expect(reportStatus("5", [undo("6", "5"), undo("7", "6")])).toEqual({ state: "in_effect" });
    expect(reportStatus("5", [undo("6", "5"), undo("7", "6"), undo("8", "7", "Ravi")])).toEqual({
      state: "undone",
      by: "Ravi",
      at: "2026-12-09T08:00:00Z",
    });
  });
});

describe("isLandReport and malaysianToday", () => {
  it("recognises a stored report and refuses other shapes", () => {
    expect(isLandReport(reportOf())).toBe(true);
    expect(isLandReport({ inspectionDate: "2026-12-08", optionIds: [], findings: [{ criterion: "Other" }] })).toBe(false);
    expect(isLandReport(null)).toBe(false);
  });

  it("gives the date in Malaysia, eight hours ahead of UTC", () => {
    expect(malaysianToday(new Date("2026-12-08T15:59:59Z"))).toBe("2026-12-08");
    expect(malaysianToday(new Date("2026-12-08T16:00:00Z"))).toBe("2026-12-09");
  });
});

describe("the assessment view", () => {
  it("links a check's evidence to the document version a report cited, and other evidence to none", () => {
    const after = applyLandReport(PARCEL, reportOf());
    const view = buildAssessmentView(after);
    const option = view.options.find((o) => o.id === OPTION_A)!;
    const ownership = option.gate1.checks.find((c) => c.criterion === "Ownership")!;
    expect(ownership.evidence.map((e) => e.document)).toEqual([{ id: DOC_1, version: 2 }]);
    const others = option.gate1.checks.filter((c) => c.criterion !== "Ownership").flatMap((c) => c.evidence);
    expect(others.every((e) => e.document === null)).toBe(true);
  });
});
