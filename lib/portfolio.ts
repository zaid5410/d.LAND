import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { recommendParcel } from "./decision-engine";
import { applyFilters, type ParcelFilters } from "./filters";
import {
  PATHWAYS,
  UTILISATIONS,
  type Gate1Status,
  type Outcome,
  type Parcel,
  type ParcelRecommendation,
  type ReviewFlag,
  type Utilisation,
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

/** A number of parcels and their total area in hectares. */
export interface AreaFigure {
  parcels: number;
  ha: number;
}

export interface PortfolioSummary {
  parcelCount: number;
  totalAreaHa: number;
  /** Distinct states and federal territories among the parcels. */
  stateCount: number;
  /**
   * Parcels and hectares by observed utilisation (ticket 29). Every
   * utilisation is present; parcels and hectares sum to `parcelCount` and
   * `totalAreaHa`.
   */
  byUtilisation: Record<Utilisation, AreaFigure>;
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

/** Rounds away floating-point noise from summing decimal hectares. */
function roundArea(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * What the summary needs to know about one parcel: its own figures and the
 * engine's result for it. The Overview screen computes these on the server
 * and summarises them on the client as filters change.
 */
export interface PortfolioRow {
  state: string;
  utilisation: Utilisation;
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
    state: parcel.state,
    utilisation: parcel.utilisation,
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
  const byUtilisation = Object.fromEntries(UTILISATIONS.map((u) => [u, { parcels: 0, ha: 0 }])) as Record<
    Utilisation,
    AreaFigure
  >;

  for (const row of rows) {
    pathwayBreakdown[row.outcome] += 1;
    byUtilisation[row.utilisation].parcels += 1;
    byUtilisation[row.utilisation].ha += row.areaHa;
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
    stateCount: new Set(rows.map((r) => r.state)).size,
    byUtilisation: Object.fromEntries(
      UTILISATIONS.map((u) => [u, { parcels: byUtilisation[u].parcels, ha: roundArea(byUtilisation[u].ha) }]),
    ) as Record<Utilisation, AreaFigure>,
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
 * computed here with `config`, before filtering, so the `review` filter can
 * read each parcel's flags. The input is not changed.
 */
export function summarisePortfolio(
  parcels: readonly Parcel[],
  filters: ParcelFilters,
  config: ScoringConfig = SCORING_CONFIG,
): PortfolioSummary {
  const rows = parcels.map((p) => ({
    id: p.id,
    district: p.district,
    ministry: p.ministry,
    ...toPortfolioRow(p, recommendParcel(p, config)),
  }));
  return summariseRows(applyFilters(rows, filters));
}
