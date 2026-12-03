import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { recommendParcel } from "./decision-engine";
import { applyFilters, type ParcelFilters } from "./filters";
import { PATHWAYS, type Outcome, type Parcel, type ParcelRecommendation, type ReviewFlag } from "./types";

// Portfolio aggregation for the Overview screen (ARCHITECTURE.md §10.3).
//
// Every figure is computed from the filtered parcel data passed in. None are
// copied from slides or national statistics.

/** Every Outcome, in display order: the input pathways, then further review. */
export const OUTCOMES: readonly Outcome[] = [...PATHWAYS, "further_review"];

const REVIEW_FLAG_KEYS: Record<ReviewFlag, true> = {
  no_eligible_options: true,
  missing_evidence: true,
  tie: true,
  low_score: true,
  material_trade_off: true,
  no_baseline: true,
};
/** Every ReviewFlag. */
export const REVIEW_FLAGS = Object.keys(REVIEW_FLAG_KEYS) as readonly ReviewFlag[];

export interface PortfolioSummary {
  parcelCount: number;
  totalAreaHa: number;
  /**
   * Holding cost over the parcels that record one. `totalMyr` is null when no
   * parcel records one, so it is shown as "Not recorded", never as RM 0.
   * `knownCount + missingCount === parcelCount`.
   */
  annualHoldingCost: { totalMyr: number | null; knownCount: number; missingCount: number };
  /** Parcels whose outcome is not `further_review`. */
  readinessCount: number;
  /** Parcels by outcome. Always sums to `parcelCount`. */
  pathwayBreakdown: Record<Outcome, number>;
  riskFlags: {
    /** Parcels raising each review flag. A parcel can raise several. */
    byFlag: Record<ReviewFlag, number>;
    /** Parcels with at least one option restricted at Gate 1. */
    restrictedParcels: number;
    /** Parcels with at least one option that needs verification at Gate 1. */
    verificationRequiredParcels: number;
  };
}

function zeroCounts<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}

/** Rounds away floating-point noise from summing decimal hectares. */
function roundArea(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Summarises the parcels that match `filters`. Pure: recommendations are
 * computed here with `config`, and the input is not changed.
 */
export function summarisePortfolio(
  parcels: readonly Parcel[],
  filters: ParcelFilters,
  config: ScoringConfig = SCORING_CONFIG,
): PortfolioSummary {
  const selected = applyFilters(parcels, filters);
  const recommendations: ParcelRecommendation[] = selected.map((p) => recommendParcel(p, config));

  const known = selected.filter((p) => p.annualHoldingCostMyr !== null);
  const pathwayBreakdown = zeroCounts(OUTCOMES);
  const byFlag = zeroCounts(REVIEW_FLAGS);
  let restrictedParcels = 0;
  let verificationRequiredParcels = 0;

  for (const rec of recommendations) {
    pathwayBreakdown[rec.outcome] += 1;
    for (const flag of new Set(rec.flags)) byFlag[flag] += 1;
    const statuses = new Set(rec.assessments.map((a) => a.gate1.status));
    if (statuses.has("restricted")) restrictedParcels += 1;
    if (statuses.has("verification_required")) verificationRequiredParcels += 1;
  }

  return {
    parcelCount: selected.length,
    totalAreaHa: roundArea(selected.reduce((sum, p) => sum + p.areaHa, 0)),
    annualHoldingCost: {
      totalMyr: known.length === 0 ? null : known.reduce((sum, p) => sum + p.annualHoldingCostMyr!, 0),
      knownCount: known.length,
      missingCount: selected.length - known.length,
    },
    readinessCount: recommendations.filter((r) => r.outcome !== "further_review").length,
    pathwayBreakdown,
    riskFlags: { byFlag, restrictedParcels, verificationRequiredParcels },
  };
}
