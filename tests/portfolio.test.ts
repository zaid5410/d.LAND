import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import originalParcelsJson from "./data/original-parcels.json";
import { evaluateGate1, recommendParcel } from "@/lib/decision-engine";
import { applyFilters, EMPTY_FILTERS, type ParcelFilters } from "@/lib/filters";
import { OUTCOMES, REVIEW_FLAGS, summarisePortfolio, type PortfolioSummary } from "@/lib/portfolio";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";
import type { Parcel } from "@/lib/types";

// Ticket 7: portfolio aggregation (ARCHITECTURE.md §10.3, §12.1).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;

// The 12 parcels from before ticket 23, for checks with exact figures. Checks
// on the whole fixture compute their expected values from the data instead.
const originalValidation = validateParcels(originalParcelsJson);
if (!originalValidation.ok) throw new Error("tests/data/original-parcels.json is invalid");
const originals: Parcel[] = originalValidation.data;

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function breakdownTotal(summary: PortfolioSummary): number {
  return sum(Object.values(summary.pathwayBreakdown));
}

const states = [...new Set(parcels.map((p) => p.state))];
const ministries = [...new Set(parcels.map((p) => p.ministry))];

const filterCases: [string, ParcelFilters][] = [
  ["no filters", EMPTY_FILTERS],
  ...states.map((state): [string, ParcelFilters] => [`state ${state}`, { ...EMPTY_FILTERS, state }]),
  ...ministries.map((ministry): [string, ParcelFilters] => [`ministry ${ministry}`, { ...EMPTY_FILTERS, ministry }]),
  ...(["idle", "underutilised", "utilised", "unknown"] as const).map((utilisation): [string, ParcelFilters] => [
    `utilisation ${utilisation}`,
    { ...EMPTY_FILTERS, utilisation: [utilisation] },
  ]),
  ["search 'dl-s'", { ...EMPTY_FILTERS, q: "dl-s" }],
  ["KPM and idle", { ...EMPTY_FILTERS, ministry: "KPM", utilisation: ["idle"] }],
  ["idle or underutilised", { ...EMPTY_FILTERS, utilisation: ["idle", "underutilised"] }],
  ...(["retain", "repurpose", "lease_shared", "consider_disposal", "further_review"] as const).map(
    (pathway): [string, ParcelFilters] => [`pathway ${pathway}`, { ...EMPTY_FILTERS, pathway }],
  ),
  ["nothing matches", { ...EMPTY_FILTERS, state: "Nowhere" }],
];

describe("summarisePortfolio: totals reconcile with filters", () => {
  // The pathway filter reads each parcel's outcome from the engine (ticket 30).
  const withOutcomes = parcels.map((p) => ({ ...p, outcome: recommendParcel(p).outcome }));
  it.each(filterCases)("%s", (_name, filters) => {
    const selected = applyFilters(withOutcomes, filters);
    const summary = summarisePortfolio(parcels, filters);

    expect(summary.parcelCount).toBe(selected.length);
    expect(summary.totalAreaHa).toBeCloseTo(sum(selected.map((p) => p.areaHa)), 9);

    const known = selected.filter((p) => p.annualHoldingCostMyr !== null);
    expect(summary.annualHoldingCost.knownCount).toBe(known.length);
    expect(summary.annualHoldingCost.missingCount).toBe(selected.length - known.length);
    expect(summary.annualHoldingCost.knownCount + summary.annualHoldingCost.missingCount).toBe(summary.parcelCount);
    expect(summary.annualHoldingCost.totalMyr).toBe(
      known.length === 0 ? null : sum(known.map((p) => p.annualHoldingCostMyr!)),
    );

    // The pathway breakdown always sums to the parcel count.
    expect(breakdownTotal(summary)).toBe(summary.parcelCount);
    expect(Object.keys(summary.pathwayBreakdown).sort()).toEqual([...OUTCOMES].sort());
    expect(summary.readinessCount).toBe(summary.parcelCount - summary.pathwayBreakdown.further_review);

    const recs = selected.map((p) => recommendParcel(p));
    for (const flag of REVIEW_FLAGS) {
      expect(summary.riskFlags.byFlag[flag]).toBe(recs.filter((r) => r.flags.includes(flag)).length);
    }
    expect(summary.riskFlags.restrictedParcels).toBe(
      recs.filter((r) => r.assessments.some((a) => a.gate1.status === "restricted")).length,
    );
    expect(summary.riskFlags.verificationRequiredParcels).toBe(
      recs.filter((r) => r.assessments.some((a) => a.gate1.status === "verification_required")).length,
    );
  });

  it("per-state summaries add up to the whole portfolio", () => {
    const whole = summarisePortfolio(parcels, EMPTY_FILTERS);
    const parts = states.map((state) => summarisePortfolio(parcels, { ...EMPTY_FILTERS, state }));
    expect(sum(parts.map((p) => p.parcelCount))).toBe(whole.parcelCount);
    expect(sum(parts.map((p) => p.totalAreaHa))).toBeCloseTo(whole.totalAreaHa, 9);
    expect(sum(parts.map((p) => p.annualHoldingCost.totalMyr ?? 0))).toBe(whole.annualHoldingCost.totalMyr);
    expect(sum(parts.map((p) => p.annualHoldingCost.missingCount))).toBe(whole.annualHoldingCost.missingCount);
    for (const outcome of OUTCOMES) {
      expect(sum(parts.map((p) => p.pathwayBreakdown[outcome]))).toBe(whole.pathwayBreakdown[outcome]);
    }
  });

  it("gives figures for the full synthetic portfolio that match the data", () => {
    const whole = summarisePortfolio(parcels, EMPTY_FILTERS);
    expect(whole.parcelCount).toBe(parcels.length);
    expect(whole.totalAreaHa).toBeCloseTo(sum(parcels.map((p) => p.areaHa)), 9);
    const known = parcels.filter((p) => p.annualHoldingCostMyr !== null);
    expect(whole.annualHoldingCost).toEqual({
      totalMyr: sum(known.map((p) => p.annualHoldingCostMyr!)),
      knownCount: known.length,
      missingCount: parcels.length - known.length,
    });
    const outcomes = parcels.map((p) => recommendParcel(p).outcome);
    for (const outcome of OUTCOMES) {
      expect(whole.pathwayBreakdown[outcome], outcome).toBe(outcomes.filter((o) => o === outcome).length);
    }
    expect(whole.readinessCount).toBe(outcomes.filter((o) => o !== "further_review").length);
  });

  it("gives the expected figures for the 12 original parcels", () => {
    const whole = summarisePortfolio(originals, EMPTY_FILTERS);
    expect(whole.parcelCount).toBe(12);
    expect(whole.totalAreaHa).toBe(66.5); // no floating-point noise
    expect(whole.annualHoldingCost).toEqual({ totalMyr: 856_000, knownCount: 11, missingCount: 1 });
    expect(whole.pathwayBreakdown).toEqual({
      retain: 2,
      repurpose: 2,
      lease_shared: 1,
      consider_disposal: 1,
      further_review: 6,
    });
    expect(whole.readinessCount).toBe(6);
  });
});

describe("summarisePortfolio: missing values", () => {
  it("reports missing holding costs and never treats them as zero", () => {
    const summary = summarisePortfolio(
      [
        makeParcel({ id: "DL-TST-001", annualHoldingCostMyr: 40_000 }),
        makeParcel({ id: "DL-TST-002", annualHoldingCostMyr: null }),
        makeParcel({ id: "DL-TST-003", annualHoldingCostMyr: null }),
      ],
      EMPTY_FILTERS,
    );
    expect(summary.annualHoldingCost).toEqual({ totalMyr: 40_000, knownCount: 1, missingCount: 2 });
  });

  it("gives a null total, not 0, when no parcel records a holding cost", () => {
    const summary = summarisePortfolio([makeParcel({ annualHoldingCostMyr: null })], EMPTY_FILTERS);
    expect(summary.annualHoldingCost).toEqual({ totalMyr: null, knownCount: 0, missingCount: 1 });
  });

  it("counts a real zero holding cost as known", () => {
    const summary = summarisePortfolio([makeParcel({ annualHoldingCostMyr: 0 })], EMPTY_FILTERS);
    expect(summary.annualHoldingCost).toEqual({ totalMyr: 0, knownCount: 1, missingCount: 0 });
  });

  it("returns zero counts for an empty selection", () => {
    const summary = summarisePortfolio([], EMPTY_FILTERS);
    expect(summary.parcelCount).toBe(0);
    expect(summary.totalAreaHa).toBe(0);
    expect(summary.annualHoldingCost).toEqual({ totalMyr: null, knownCount: 0, missingCount: 0 });
    expect(breakdownTotal(summary)).toBe(0);
  });
});

describe("summarisePortfolio: risk flags", () => {
  it("counts each flag once per parcel and gate 1 problems by parcel", () => {
    const tied = makeParcel({
      id: "DL-TST-001",
      options: [
        makeOption({ id: "R", pathway: "retain", ratings: makeRatings(2) }),
        makeOption({ id: "A", pathway: "repurpose", ratings: makeRatings(4) }),
        makeOption({ id: "B", pathway: "lease_shared", ratings: makeRatings(4) }),
        makeOption({ id: "X", pathway: "consider_disposal", checks: [makeCheck({ status: "fail" })] }),
        makeOption({ id: "Y", pathway: "consider_disposal", checks: [makeCheck({ status: "fail" })] }),
      ],
    });
    const missing = makeParcel({
      id: "DL-TST-002",
      options: [
        makeOption({ id: "R", ratings: makeRatings(3, { readiness: makeRating(null) }) }),
        makeOption({ id: "V", pathway: "repurpose", checks: [makeCheck({ status: "unknown" })] }),
      ],
    });
    const summary = summarisePortfolio([tied, missing], EMPTY_FILTERS);
    expect(summary.riskFlags.byFlag.tie).toBe(1);
    expect(summary.riskFlags.byFlag.missing_evidence).toBe(1);
    expect(summary.riskFlags.byFlag.no_baseline).toBe(0);
    expect(summary.riskFlags.restrictedParcels).toBe(1);
    expect(summary.riskFlags.verificationRequiredParcels).toBe(1);
    expect(summary.riskFlags.gate1IssueParcels).toBe(2);
    expect(summary.pathwayBreakdown.further_review).toBe(2);
    expect(summary.readinessCount).toBe(0);
  });
});

describe("summarisePortfolio: gate 1 issues", () => {
  it("counts a parcel that is both restricted and needs verification once", () => {
    const both = makeParcel({
      options: [
        makeOption({ id: "R" }),
        makeOption({ id: "F", pathway: "repurpose", checks: [makeCheck({ status: "fail" })] }),
        makeOption({ id: "U", pathway: "lease_shared", checks: [makeCheck({ status: "unknown" })] }),
      ],
    });
    const { riskFlags } = summarisePortfolio([both, makeParcel({ id: "DL-TST-002" })], EMPTY_FILTERS);
    expect(riskFlags.restrictedParcels).toBe(1);
    expect(riskFlags.verificationRequiredParcels).toBe(1);
    expect(riskFlags.gate1IssueParcels).toBe(1);
  });

  it("matches the 12 original parcels: 3 restricted, 3 need verification, 5 parcels in all", () => {
    const { riskFlags } = summarisePortfolio(originals, EMPTY_FILTERS);
    expect(riskFlags).toMatchObject({ restrictedParcels: 3, verificationRequiredParcels: 3, gate1IssueParcels: 5 });
  });

  it("matches Gate 1 for every parcel in the fixture", () => {
    const statuses = parcels.map((p) => p.options.map((o) => evaluateGate1(o).status));
    const restricted = statuses.filter((s) => s.includes("restricted")).length;
    const verification = statuses.filter((s) => s.includes("verification_required")).length;
    const either = statuses.filter((s) => s.some((status) => status !== "eligible")).length;
    const { riskFlags } = summarisePortfolio(parcels, EMPTY_FILTERS);
    expect(riskFlags).toMatchObject({
      restrictedParcels: restricted,
      verificationRequiredParcels: verification,
      gate1IssueParcels: either,
    });
    expect(restricted).toBeGreaterThan(3);
  });
});

describe("summarisePortfolio: purity", () => {
  it("does not change its input and is deterministic", () => {
    const before = structuredClone(parcels);
    const filters = { ...EMPTY_FILTERS, ministry: "KPM" };
    expect(summarisePortfolio(parcels, filters)).toEqual(summarisePortfolio(parcels, filters));
    expect(parcels).toEqual(before);
  });
});
