import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { PATHWAY_LABELS, recommendParcel } from "./decision-engine";
import {
  FILTER_PARAMS,
  REVIEW_FILTER_LABELS,
  serialiseFilters,
  type FilterableParcel,
  type ParcelFilters,
} from "./filters";
import { RISK_KIND_LABELS, UTILISATION_LABELS, riskItems } from "./overview";
import type { Evidence, Outcome, Parcel, Pathway, ReviewFlag } from "./types";

// Data for the land register (ticket 15; ARCHITECTURE.md §10.1, §10.2).
//
// The server loads the parcels and runs the engine once per parcel. This module
// turns each into a small, serialisable `RegisterParcel` holding the table row
// and the detail panel's facts and evidence. The client filters the rows with
// `applyFilters` and picks the selected parcel from the URL. Every sentence is
// built from the data and the engine's result: nothing is hard-coded per parcel.

/** The URL parameter holding the selected parcel's ID. */
export const PARCEL_PARAM = "parcel";

/** Gate 1 counts across one parcel's options, for the verification status. */
export interface VerificationSummary {
  optionCount: number;
  eligibleCount: number;
  /** Pathways of the options blocked by a failed check, in option order. */
  restricted: Pathway[];
  /** Pathways of the options blocked by an unknown check or no checks, in option order. */
  verificationRequired: Pathway[];
  /** Checks, other than `not_applicable` ones, that cite no evidence. */
  checksWithoutEvidence: number;
}

/** Everything the register's table and detail panel need about one parcel. */
export interface RegisterParcel extends FilterableParcel {
  areaHa: number;
  titleStatus: string | null;
  annualHoldingCostMyr: number | null;
  indicativeValueMyr: number | null;
  hasLocation: boolean;
  evidence: Evidence[];
  outcome: Outcome;
  /** The engine's review flags, for the `review` filter (ticket 29). */
  flags: readonly ReviewFlag[];
  /**
   * Label of the parcel's first risk flag (Overview order), or null. When a
   * pathway is suggested, Gate 1 flags on its other options are left out here:
   * they do not stop the suggestion, and the detail panel's verification status
   * lists them.
   */
  flag: string | null;
  verification: VerificationSummary;
}

function verificationSummary(parcel: Parcel, statuses: readonly string[]): VerificationSummary {
  const pathwaysWith = (status: string) =>
    parcel.options.filter((_, i) => statuses[i] === status).map((o) => o.pathway);
  return {
    optionCount: parcel.options.length,
    eligibleCount: statuses.filter((s) => s === "eligible").length,
    restricted: pathwaysWith("restricted"),
    verificationRequired: pathwaysWith("verification_required"),
    checksWithoutEvidence: parcel.options
      .flatMap((o) => o.checks)
      .filter((c) => c.status !== "not_applicable" && c.evidenceIds.length === 0).length,
  };
}

/** The register's per-parcel data, in the order given. Runs the engine once per parcel. Pure. */
export function buildRegisterParcels(
  parcels: readonly Parcel[],
  config: ScoringConfig = SCORING_CONFIG,
): RegisterParcel[] {
  return parcels.map((parcel) => {
    const recommendation = recommendParcel(parcel, config);
    // The engine assesses options in input order; look them up by ID to be safe.
    const statuses = parcel.options.map(
      (o) => recommendation.assessments.find((a) => a.optionId === o.id)?.gate1.status ?? "verification_required",
    );
    const gate1Kinds = new Set(["restricted", "verification_required"]);
    const risks = riskItems(parcel, recommendation, config).filter(
      (r) => recommendation.outcome === "further_review" || !gate1Kinds.has(r.kind),
    );
    return {
      id: parcel.id,
      state: parcel.state,
      district: parcel.district,
      ministry: parcel.ministry,
      utilisation: parcel.utilisation,
      areaHa: parcel.areaHa,
      titleStatus: parcel.titleStatus,
      annualHoldingCostMyr: parcel.annualHoldingCostMyr,
      indicativeValueMyr: parcel.indicativeValueMyr,
      hasLocation: parcel.location !== null,
      evidence: parcel.evidence.map((e) => ({ ...e })),
      outcome: recommendation.outcome,
      flags: [...recommendation.flags],
      flag: risks[0] ? RISK_KIND_LABELS[risks[0].kind] : null,
      verification: verificationSummary(parcel, statuses),
    };
  });
}

/**
 * The parcel the detail panel shows: the one named in the URL if it is among
 * the parcels shown, otherwise the first parcel shown, or null when none are.
 */
export function selectParcel<T extends { id: string }>(shown: readonly T[], selectedId: string | null): T | null {
  return shown.find((p) => p.id === selectedId) ?? shown[0] ?? null;
}

/** Link to the register with these filters and this parcel selected. */
export function registerHref(filters: ParcelFilters, parcelId: string | null): string {
  const params = new URLSearchParams(serialiseFilters(filters));
  if (parcelId) params.set(PARCEL_PARAM, parcelId);
  const query = params.toString();
  return query ? `/land?${query}` : "/land";
}

function lowerPathways(pathways: readonly Pathway[]): string {
  return pathways.map((p) => PATHWAY_LABELS[p].toLowerCase()).join(", ");
}

/** The verification box's heading and detail line. Pure. */
export function verificationText(v: VerificationSummary): { heading: string; detail: string } {
  let heading: string;
  if (v.optionCount === 0) {
    heading = "Verification status: no options recorded";
  } else if (v.verificationRequired.length > 0) {
    const n = v.verificationRequired.length;
    heading = `Verification status: Gate 1 checks need verification for ${n} ${n === 1 ? "option" : "options"}`;
  } else if (v.checksWithoutEvidence > 0) {
    const n = v.checksWithoutEvidence;
    heading = `Verification status: ${n} Gate 1 ${n === 1 ? "check cites" : "checks cite"} no evidence`;
  } else {
    heading = "Verification status: evidence recorded for all Gate 1 checks";
  }
  const parts = [`${v.optionCount} ${v.optionCount === 1 ? "option" : "options"} assessed`, `${v.eligibleCount} eligible`];
  if (v.restricted.length > 0) parts.push(`${v.restricted.length} restricted (${lowerPathways(v.restricted)})`);
  if (v.verificationRequired.length > 0) {
    parts.push(`${v.verificationRequired.length} need verification (${lowerPathways(v.verificationRequired)})`);
  }
  return { heading, detail: parts.join(" · ") };
}

/** The set filters as short labels ("State: Johor"), in URL parameter order. Pure. */
export function activeFilterLabels(filters: ParcelFilters): string[] {
  const labels: Record<(typeof FILTER_PARAMS)[number], string> = {
    q: "Search",
    state: "State",
    ministry: "Ministry",
    utilisation: "Utilisation",
    review: "Review",
  };
  // Search first, as on the filter bar.
  const order = ["q", ...FILTER_PARAMS.filter((k) => k !== "q")] as const;
  return order.flatMap((key) => {
    const value = filters[key]?.trim();
    if (!value) return [];
    const shown =
      key === "utilisation" && filters.utilisation
        ? UTILISATION_LABELS[filters.utilisation]
        : key === "review" && filters.review
          ? REVIEW_FILTER_LABELS[filters.review]
          : value;
    return [`${labels[key]}: ${shown}`];
  });
}

const COUNT_WORDS = ["", "", "both", "all three", "all four", "all five"];

/** The empty state's explanation, for example "None of the 12 synthetic parcels match all four filters." */
export function emptyStateText(totalParcels: number, activeCount: number): string {
  const which =
    activeCount <= 1 ? "this filter" : `${COUNT_WORDS[activeCount] ?? `all ${activeCount}`} filters`;
  return `None of the ${totalParcels} synthetic parcels match ${which}. Remove a filter or clear them all to see the full register.`;
}
