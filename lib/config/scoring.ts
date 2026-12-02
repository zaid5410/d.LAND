import type { Dimension } from "../types";

// The single, versioned scoring configuration (ARCHITECTURE.md §8.1).
//
// Any change to weights, bands or thresholds requires a new `version` string.
// The version is shown on every assessment, and /method renders this object
// directly so the documentation cannot drift from the code.

/**
 * The shape of a scoring configuration. Engine functions take one as an
 * argument (defaulting to SCORING_CONFIG), so tests can inject alternatives.
 */
export interface ScoringConfig {
  version: string;
  status: string;
  /** Points available per dimension. Must sum to 100. */
  weights: Readonly<Record<Dimension, number>>;
  /** Lower bounds: score ≥ high → high; score ≥ moderate → moderate; otherwise low. */
  bands: Readonly<{ high: number; moderate: number }>;
  /** Highest rating value. A contribution is weight × rating / ratingMax. */
  ratingMax: number;
  /**
   * Material trade-off (D10): flagged when the top option rates at most
   * `topMax` on any dimension where the baseline rates at least `baselineMin`.
   */
  materialTradeOff: Readonly<{ topMax: number; baselineMin: number }>;
}

export const SCORING_CONFIG = {
  version: "2026-12-demo-1",
  status: "illustrative, unvalidated",
  weights: { publicNeed: 25, fiscalValue: 20, readiness: 20, sustainability: 20, socialBenefit: 15 },
  bands: { high: 75, moderate: 50 }, // ≥75 high, 50–<75 moderate, <50 low
  ratingMax: 5,
  materialTradeOff: { topMax: 1, baselineMin: 3 }, // top ≤ 1 where baseline ≥ 3 (D10)
} as const satisfies ScoringConfig;
