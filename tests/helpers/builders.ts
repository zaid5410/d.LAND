import type { Check, Dimension, Evidence, LandOption, Parcel, Rating } from "@/lib/types";
import { DIMENSIONS } from "@/lib/types";

// Test builders (ARCHITECTURE.md §6). Each returns a fresh, valid, synthetic
// object; pass overrides for only the fields a test cares about.

export function makeEvidence(overrides: Partial<Evidence> = {}): Evidence {
  return {
    id: "EV-TEST-1",
    description: "Synthetic test evidence",
    source: "Synthetic test source",
    asOf: "2026-01-01",
    synthetic: true,
    ...overrides,
  };
}

export function makeCheck(overrides: Partial<Check> = {}): Check {
  return {
    criterion: "Title is clear",
    status: "pass",
    reason: "Synthetic test check",
    evidenceIds: ["EV-TEST-1"],
    ...overrides,
  };
}

export function makeRating(value: Rating["value"] = 3, overrides: Partial<Rating> = {}): Rating {
  return { value, reason: "Synthetic test rating", evidenceIds: ["EV-TEST-1"], ...overrides };
}

/** Every dimension rated `value`, with optional per-dimension overrides. */
export function makeRatings(
  value: Rating["value"] = 3,
  overrides: Partial<Record<Dimension, Rating>> = {},
): Record<Dimension, Rating> {
  const ratings = Object.fromEntries(DIMENSIONS.map((d) => [d, makeRating(value)])) as Record<
    Dimension,
    Rating
  >;
  return { ...ratings, ...overrides };
}

/** An option that passes Gate 1 and has every dimension rated 3. */
export function makeOption(overrides: Partial<LandOption> = {}): LandOption {
  return {
    id: "OPT-RETAIN",
    pathway: "retain",
    checks: [makeCheck()],
    ratings: makeRatings(3),
    capitalCostMyr: 0,
    annualNetCostMyr: 10_000,
    fundingStatus: "not_required",
    risks: [],
    nonMonetisedImpacts: [],
    leadAgency: "Synthetic Lead Agency",
    consultedAgencies: [],
    requiredApprovals: [],
    nextAction: "Confirm current use",
    reviewDate: "2027-06-30",
    ...overrides,
  };
}

/** A parcel with one piece of evidence and a single `retain` option. */
export function makeParcel(overrides: Partial<Parcel> = {}): Parcel {
  return {
    id: "DL-TST-001",
    // State and ministry must be listed in lib/config (validation, ticket 23).
    state: "Selangor",
    district: "Synthetic District",
    ministry: "KPM",
    areaHa: 1.5,
    utilisation: "idle",
    titleStatus: "Synthetic title",
    annualHoldingCostMyr: 10_000,
    indicativeValueMyr: 1_000_000,
    location: null,
    evidence: [makeEvidence()],
    options: [makeOption()],
    ...overrides,
  };
}
