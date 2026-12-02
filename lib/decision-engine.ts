import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import {
  DIMENSIONS,
  type Dimension,
  type DimensionContribution,
  type Gate1Result,
  type Gate1Status,
  type Gate2Result,
  type Gate3Result,
  type LandOption,
  type ScoreBand,
} from "./types";

// Decision engine, part 1: Gates 1–3 (ARCHITECTURE.md §8.2, §8.3, §8.6).
//
// Every function here is pure: no I/O, no clock, no randomness, and inputs are
// never mutated. The scoring configuration is an argument that defaults to
// SCORING_CONFIG, so tests can inject alternatives. Results are computed on
// every request and never stored (D13).

/**
 * Attached to every Gate 3 result. Authorisation is outside the MVP, so the
 * engine never produces or implies an approval (D7).
 */
export const ADVISORY_NOTICE =
  "Advisory only. This tool suggests options for review; it does not grant, record or imply any approval. " +
  "All authorisation happens outside d.LAND through the responsible agencies.";

/** A Gate 1 result that passed: the only kind Gate 2 may score. */
export type EligibleGate1Result = Gate1Result & { status: "eligible" };

/** A Gate 1 result that blocks the option: restricted or verification required. */
export type BlockedGate1Result = Gate1Result & { status: Exclude<Gate1Status, "eligible"> };

/** The only Gate 2 result an option that did not pass Gate 1 can have (D8). */
export type NotAssessedGate2Result = Extract<Gate2Result, { status: "not_assessed" }>;

const NOT_ASSESSED: NotAssessedGate2Result = { status: "not_assessed", reason: "gate1_not_eligible" };

// ---------------------------------------------------------------------------
// Gate 1: permissibility (§8.2)
// ---------------------------------------------------------------------------

/**
 * Any `fail` → restricted (blocking = the fails). Otherwise any `unknown`, or
 * zero checks, → verification_required (blocking = the unknowns). Otherwise
 * eligible: "eligible for comparative appraisal, not legally approved".
 * `not_applicable` is non-blocking. Checks keep their source order.
 *
 * The return type is a union on `status`, so checking the status narrows the
 * result and selects the matching evaluateGate2 overload.
 */
export function evaluateGate1(option: LandOption): EligibleGate1Result | BlockedGate1Result {
  const checks = [...option.checks];
  const fails = checks.filter((c) => c.status === "fail");
  if (fails.length > 0) {
    return { status: "restricted", blocking: fails, checks };
  }
  const unknowns = checks.filter((c) => c.status === "unknown");
  if (unknowns.length > 0 || checks.length === 0) {
    // With zero checks the gate has not been checked, so it cannot pass.
    return { status: "verification_required", blocking: unknowns, checks };
  }
  return { status: "eligible", blocking: [], checks };
}

// ---------------------------------------------------------------------------
// Gate 2: worth and deliverability (§8.3, D6, D8)
// ---------------------------------------------------------------------------

/** ≥ bands.high → high; ≥ bands.moderate → moderate; otherwise low. */
export function scoreBand(score: number, config: ScoringConfig = SCORING_CONFIG): ScoreBand {
  if (score >= config.bands.high) return "high";
  if (score >= config.bands.moderate) return "moderate";
  return "low";
}

/**
 * Scores an option that passed Gate 1. A Gate 1 result that is not eligible
 * can only produce `not_assessed`, and the overloads make that visible in the
 * type, so code that reads a score from a blocked option does not compile.
 *
 * As a second guard, Gate 1 is re-evaluated from the option itself: a caller
 * cannot obtain a score by passing an `eligible` result that belongs to a
 * different option or was built by hand. Gate 1 is absolute.
 *
 * Any null rating gives `incomplete` with the missing dimensions and no
 * partial total. The score must be an exact integer (D6); a configuration
 * that breaks this throws instead of rounding.
 */
export function evaluateGate2(
  option: LandOption,
  gate1: BlockedGate1Result,
  config?: ScoringConfig,
): NotAssessedGate2Result;
export function evaluateGate2(option: LandOption, gate1: Gate1Result, config?: ScoringConfig): Gate2Result;
export function evaluateGate2(
  option: LandOption,
  gate1: Gate1Result,
  config: ScoringConfig = SCORING_CONFIG,
): Gate2Result {
  if (gate1.status !== "eligible" || evaluateGate1(option).status !== "eligible") {
    return { ...NOT_ASSESSED };
  }

  const contributions: DimensionContribution[] = DIMENSIONS.map((dimension) => {
    const rating = option.ratings[dimension];
    const weight = config.weights[dimension];
    return {
      dimension,
      weight,
      rating: rating.value,
      points: rating.value === null ? null : (weight * rating.value) / config.ratingMax,
      reason: rating.reason,
      evidenceIds: [...rating.evidenceIds],
    };
  });

  const missing: Dimension[] = contributions.filter((c) => c.points === null).map((c) => c.dimension);
  if (missing.length > 0) {
    return { status: "incomplete", contributions, missing };
  }

  const score = contributions.reduce((sum, c) => sum + (c.points as number), 0);
  if (!Number.isInteger(score)) {
    throw new Error(
      `Scoring config ${config.version} produced a non-integer score (${score}) for option ${option.id}; ` +
        "weights × ratings / ratingMax must be integers (D6).",
    );
  }
  return { status: "complete", contributions, score, band: scoreBand(score, config) };
}

// ---------------------------------------------------------------------------
// Gate 3: authorisation (§8.6)
// ---------------------------------------------------------------------------

/**
 * Maps the option's responsibility fields and always attaches the advisory
 * notice. Approval status and edits live in the action tracker (§10).
 */
export function evaluateGate3(option: LandOption): Gate3Result {
  return {
    leadAgency: option.leadAgency,
    consultedAgencies: [...option.consultedAgencies],
    requiredApprovals: [...option.requiredApprovals],
    nextAction: option.nextAction,
    reviewDate: option.reviewDate,
    advisoryNotice: ADVISORY_NOTICE,
  };
}
