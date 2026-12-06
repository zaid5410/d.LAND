import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { recommendParcel } from "./decision-engine";
import { applyFilters, type ParcelFilters } from "./filters";
import {
  PATHWAYS,
  type Gate1Status,
  type Outcome,
  type Parcel,
  type ParcelRecommendation,
  type ReviewFlag,
} from "./types";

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
    /**
     * Parcels with at least one option restricted or needing verification.
     * Not the sum of the two counts above: a parcel can be in both.
     */
    gate1IssueParcels: number;
  };
}

function zeroCounts<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}

/** Rounds away floating-point noise from summing decimal hectares (to 6 places: estimated lots, ticket 36, carry up to 6). */
function roundArea(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/**
 * What the summary needs to know about one parcel: its own figures and the
 * engine's result for it. The Overview screen computes these on the server
 * and summarises them on the client as filters change.
 */
export interface PortfolioRow {
  areaHa: number;
  annualHoldingCostMyr: number | null;
  outcome: Outcome;
  flags: readonly ReviewFlag[];
  /** The Gate 1 status of each of the parcel's options. */
  gate1Statuses: readonly Gate1Status[];
}

/** One parcel's summary row, from the parcel and its recommendation. */
export function toPortfolioRow(parcel: Parcel, recommendation: ParcelRecommendation): PortfolioRow {
  return {
    areaHa: parcel.areaHa,
    annualHoldingCostMyr: parcel.annualHoldingCostMyr,
    outcome: recommendation.outcome,
    flags: recommendation.flags,
    gate1Statuses: recommendation.assessments.map((a) => a.gate1.status),
  };
}

/** Summarises rows that are already filtered. Pure; the input is not changed. */
export function summariseRows(rows: readonly PortfolioRow[]): PortfolioSummary {
  const known = rows.filter((r) => r.annualHoldingCostMyr !== null);
  const pathwayBreakdown = zeroCounts(OUTCOMES);
  const byFlag = zeroCounts(REVIEW_FLAGS);
  let restrictedParcels = 0;
  let verificationRequiredParcels = 0;
  let gate1IssueParcels = 0;

  for (const row of rows) {
    pathwayBreakdown[row.outcome] += 1;
    for (const flag of new Set(row.flags)) byFlag[flag] += 1;
    const statuses = new Set(row.gate1Statuses);
    const restricted = statuses.has("restricted");
    const verification = statuses.has("verification_required");
    if (restricted) restrictedParcels += 1;
    if (verification) verificationRequiredParcels += 1;
    if (restricted || verification) gate1IssueParcels += 1;
  }

  return {
    parcelCount: rows.length,
    totalAreaHa: roundArea(rows.reduce((sum, r) => sum + r.areaHa, 0)),
    annualHoldingCost: {
      totalMyr: known.length === 0 ? null : known.reduce((sum, r) => sum + r.annualHoldingCostMyr!, 0),
      knownCount: known.length,
      missingCount: rows.length - known.length,
    },
    readinessCount: rows.filter((r) => r.outcome !== "further_review").length,
    pathwayBreakdown,
    riskFlags: { byFlag, restrictedParcels, verificationRequiredParcels, gate1IssueParcels },
  };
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
  // Rows first, so the review filter (ticket 29) can read the engine's flags.
  const rows = parcels.map((p) => ({ ...p, ...toPortfolioRow(p, recommendParcel(p, config)) }));
  return summariseRows(applyFilters(rows, filters));
}
