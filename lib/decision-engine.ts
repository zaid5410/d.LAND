import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import type {
  Check,
  DimensionContribution,
  Gate1Result,
  Gate1Status,
  Gate2Result,
  Gate3Result,
  LandOption,
  ScoreBand,
} from "./types";
import { DIMENSIONS } from "./types";

// The decision engine (ARCHITECTURE.md §8). Every function is pure: it reads
// its arguments, never mutates them, and returns fresh objects that share no
// arrays with the input. The scoring configuration is an argument that
// defaults to SCORING_CONFIG, so tests can inject alternatives.
//
// Ticket 5 builds Gates 1–3 and scoreBand(). Ticket 6 adds assessOption() and
// recommendParcel().

/** A Gate 1 result that passed: the only kind Gate 2 may score (D8). */
export type EligibleGate1 = Gate1Result & { status: "eligible" };
/** A Gate 1 result that did not pass: Gate 2 can only be `not_assessed` (D8). */
export type BlockedGate1 = Gate1Result & { status: Exclude<Gate1Status, "eligible"> };

export type Gate2NotAssessed = Extract<Gate2Result, { status: "not_assessed" }>;
export type Gate2Assessed = Exclude<Gate2Result, { status: "not_assessed" }>;

/**
 * Always attached to Gate 3 (§8.6). The engine suggests options for review;
 * it never authorises anything.
 */
export const GATE3_ADVISORY_NOTICE =
  "Advisory only. This assessment is suggested for review and does not authorise any action. " +
  "Authorisation, including every approval listed here, happens outside d.LAND through the " +
  "responsible agencies.";

function copyCheck(check: Check): Check {
  return { ...check, evidenceIds: [...check.evidenceIds] };
}

// ---------------------------------------------------------------------------
// Gate 1: permissibility (§8.2)
// ---------------------------------------------------------------------------

/**
 * Any `fail` → `restricted` (blocking = the fails). Otherwise any `unknown`,
 * or no checks at all → `verification_required` (blocking = the unknowns).
 * Otherwise `eligible`: eligible for comparative appraisal, not legally
 * approved. `not_applicable` never blocks.
 */
export function evaluateGate1(option: LandOption): Gate1Result {
  const checks = option.checks.map(copyCheck);
  const fails = checks.filter((c) => c.status === "fail");
  const unknowns = checks.filter((c) => c.status === "unknown");

  if (fails.length > 0) return { status: "restricted", blocking: fails, checks };
  // You cannot pass a gate you have not checked.
  if (unknowns.length > 0 || checks.length === 0) {
    return { status: "verification_required", blocking: unknowns, checks };
  }
  return { status: "eligible", blocking: [], checks };
}

// ---------------------------------------------------------------------------
// Gate 2: worth and deliverability (§8.3)
// ---------------------------------------------------------------------------

/**
 * Scores an option that passed Gate 1. An option that did not pass is
 * `not_assessed` and has no score: the result type only carries a score on
 * the `complete` variant (D8). If any rating is unknown the result is
 * `incomplete` with the missing dimensions and no partial total.
 *
 * `gate1` must be this option's own Gate 1 result; a mismatched one throws,
 * so a score can never be obtained for an option that is not eligible.
 */
export function evaluateGate2(
  option: LandOption,
  gate1: BlockedGate1,
  config?: ScoringConfig,
): Gate2NotAssessed;
export function evaluateGate2(
  option: LandOption,
  gate1: EligibleGate1,
  config?: ScoringConfig,
): Gate2Assessed;
export function evaluateGate2(
  option: LandOption,
  gate1: Gate1Result,
  config?: ScoringConfig,
): Gate2Result;
export function evaluateGate2(
  option: LandOption,
  gate1: Gate1Result,
  config: ScoringConfig = SCORING_CONFIG,
): Gate2Result {
  const actual = evaluateGate1(option).status;
  if (gate1.status !== actual) {
    throw new Error(
      `Gate 1 result for option ${option.id} says "${gate1.status}" but the option is "${actual}".`,
    );
  }
  if (gate1.status !== "eligible") return { status: "not_assessed", reason: "gate1_not_eligible" };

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

  const missing = contributions.filter((c) => c.points === null).map((c) => c.dimension);
  if (missing.length > 0) return { status: "incomplete", contributions, missing };

  const score = contributions.reduce((sum, c) => sum + (c.points ?? 0), 0);
  // D6: scores are exact integers, so ties can use ===. A config that breaks
  // this must fail loudly rather than introduce floating-point ties.
  if (!Number.isInteger(score)) {
    throw new Error(
      `Scoring config ${config.version} gives option ${option.id} a non-integer score (${score}).`,
    );
  }
  return { status: "complete", contributions, score, band: scoreBand(score, config) };
}

/** ≥ bands.high → `high`; ≥ bands.moderate → `moderate`; otherwise `low`. */
export function scoreBand(score: number, config: ScoringConfig = SCORING_CONFIG): ScoreBand {
  if (score >= config.bands.high) return "high";
  if (score >= config.bands.moderate) return "moderate";
  return "low";
}

// ---------------------------------------------------------------------------
// Gate 3: authorisation (§8.6)
// ---------------------------------------------------------------------------

/**
 * Maps the option's responsibility fields and always attaches the advisory
 * notice. Approval status and edits to the next action live in the action
 * tracker, not here.
 */
export function evaluateGate3(option: LandOption): Gate3Result {
  return {
    leadAgency: option.leadAgency,
    consultedAgencies: [...option.consultedAgencies],
    requiredApprovals: [...option.requiredApprovals],
    nextAction: option.nextAction,
    reviewDate: option.reviewDate,
    advisoryNotice: GATE3_ADVISORY_NOTICE,
  };
}
