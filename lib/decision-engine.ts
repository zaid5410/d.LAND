import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import {
  DIMENSIONS,
  type BaselineComparison,
  type BaselineSide,
  type Check,
  type Dimension,
  type DimensionContribution,
  type Gate1Result,
  type Gate1Status,
  type Gate2Result,
  type Gate3Result,
  type LandOption,
  type OptionAssessment,
  type Outcome,
  type Parcel,
  type ParcelRecommendation,
  type Pathway,
  type ReviewFlag,
  type ScoreBand,
} from "./types";

// Decision engine (ARCHITECTURE.md §8): Gates 1–3 (§8.2, §8.3, §8.6), the
// baseline comparison (§8.4) and the parcel recommendation (§8.5).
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

// ---------------------------------------------------------------------------
// Labels used in rationale text
// ---------------------------------------------------------------------------

/**
 * How every baseline comparison's cost figures must be labelled. Costs are
 * modelled estimates, never realised money and never "savings" (§8.4).
 */
export const COST_BASIS_LABEL = "Indicative / modelled";

/** Display names for pathways, matching the mockup. */
export const PATHWAY_LABELS: Readonly<Record<Pathway, string>> = {
  retain: "Retain",
  repurpose: "Repurpose",
  lease_shared: "Lease / shared use",
  consider_disposal: "Consider disposal",
};

/** Display names for scoring dimensions. */
export const DIMENSION_LABELS: Readonly<Record<Dimension, string>> = {
  publicNeed: "Public need",
  fiscalValue: "Fiscal value",
  readiness: "Readiness",
  sustainability: "Sustainability",
  socialBenefit: "Social benefit",
};

// ---------------------------------------------------------------------------
// Baseline comparison (§8.4)
// ---------------------------------------------------------------------------

function completeScore(gate2: Gate2Result): number | null {
  return gate2.status === "complete" ? gate2.score : null;
}

function baselineSide(option: LandOption, gate2: Gate2Result): BaselineSide {
  return {
    optionId: option.id,
    pathway: option.pathway,
    score: completeScore(gate2),
    capitalCostMyr: option.capitalCostMyr,
    annualNetCostMyr: option.annualNetCostMyr,
    fundingStatus: option.fundingStatus,
    risks: [...option.risks],
    nonMonetisedImpacts: [...option.nonMonetisedImpacts],
  };
}

function gate2Of(option: LandOption, config: ScoringConfig): Gate2Result {
  return evaluateGate2(option, evaluateGate1(option), config);
}

/**
 * Runs Gates 1–3 for one option and compares it with the parcel's baseline
 * (its `retain` option, the status quo).
 *
 * `vsBaseline` is null when there is no baseline, or when `option` is the
 * baseline itself (matched by ID). Otherwise both sides are shown in full:
 * score difference only when both Gate 2 scores are complete, costs labelled
 * COST_BASIS_LABEL, funding status, and risks and non-monetised impacts side
 * by side. Nothing is netted off or converted into money.
 */
export function assessOption(
  option: LandOption,
  baseline: LandOption | null,
  config: ScoringConfig = SCORING_CONFIG,
): OptionAssessment {
  // Gate 1 is computed once and the same object is passed to Gate 2.
  const gate1 = evaluateGate1(option);
  const gate2 = evaluateGate2(option, gate1, config);

  let vsBaseline: BaselineComparison | null = null;
  if (baseline !== null && baseline.id !== option.id) {
    const optionSide = baselineSide(option, gate2);
    const baseSide = baselineSide(baseline, gate2Of(baseline, config));
    vsBaseline = {
      baselineOptionId: baseline.id,
      scoreDifference:
        optionSide.score !== null && baseSide.score !== null ? optionSide.score - baseSide.score : null,
      option: optionSide,
      baseline: baseSide,
    };
  }

  return {
    optionId: option.id,
    pathway: option.pathway,
    gate1,
    gate2,
    gate3: evaluateGate3(option),
    vsBaseline,
  };
}

// ---------------------------------------------------------------------------
// Recommendation (§8.5, D7, D10)
// ---------------------------------------------------------------------------

/** One dimension where a top option is materially weaker than the baseline (D10). */
interface TradeOff {
  optionId: string;
  dimension: Dimension;
  rating: number;
  baselineRating: number;
}

/**
 * Material trade-off (D10): the option rates ≤ topMax on a dimension where the
 * baseline rates ≥ baselineMin. Raw ratings are compared, whatever the
 * baseline's own gate results. A null rating on either side never triggers it.
 */
function tradeOffs(option: LandOption, baseline: LandOption, config: ScoringConfig): TradeOff[] {
  const { topMax, baselineMin } = config.materialTradeOff;
  const found: TradeOff[] = [];
  for (const dimension of DIMENSIONS) {
    const rating = option.ratings[dimension].value;
    const baselineRating = baseline.ratings[dimension].value;
    if (rating === null || baselineRating === null) continue;
    if (rating <= topMax && baselineRating >= baselineMin) {
      found.push({ optionId: option.id, dimension, rating, baselineRating });
    }
  }
  return found;
}

/** "A", "A and B", "A, B and C". */
function joinWithAnd(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function points(n: number): string {
  return `${n} ${n === 1 ? "point" : "points"}`;
}

/**
 * The single recommendation for a parcel. Pure and deterministic: the same
 * parcel and configuration always give a deep-equal result, and the input is
 * never mutated.
 *
 * - No eligible option → `further_review` + `no_eligible_options`.
 * - Any eligible option without a complete score → `further_review` +
 *   `missing_evidence`, with the missing dimensions listed.
 * - Otherwise the top-scoring eligible options are suggested for review. A
 *   tie, a top score below the moderate band, or a material trade-off against
 *   the baseline sends the parcel to `further_review`, but the top IDs are
 *   still listed. The engine never picks one side of a tie.
 * - No `retain` option → `no_baseline`, which also means `further_review`.
 * - Retain on top with no flags gives `retain` (strategic retention).
 *
 * The baseline is the first `retain` option in source order. `blockingChecks`
 * lists the blocking checks of every option blocked at Gate 1. `rationale` is
 * built only from the fixed templates below and the data's reason strings.
 * There is no approved state (D7).
 */
export function recommendParcel(
  parcel: Parcel,
  config: ScoringConfig = SCORING_CONFIG,
): ParcelRecommendation {
  const options = parcel.options;
  const baseline = options.find((o) => o.pathway === "retain") ?? null;
  const assessments = options.map((o) => assessOption(o, baseline, config));

  // Pathway label, with the option ID added when the parcel has two options on
  // the same pathway, so rationale lines are never ambiguous.
  const label = (optionId: string): string => {
    const option = options.find((o) => o.id === optionId)!;
    const shared = options.filter((o) => o.pathway === option.pathway).length > 1;
    return shared ? `${PATHWAY_LABELS[option.pathway]} (${option.id})` : PATHWAY_LABELS[option.pathway];
  };

  const blockingChecks: { optionId: string; check: Check }[] = assessments.flatMap((a) =>
    a.gate1.status === "eligible" ? [] : a.gate1.blocking.map((check) => ({ optionId: a.optionId, check })),
  );
  const missingEvidence: { optionId: string; dimension: Dimension }[] = assessments.flatMap((a) =>
    a.gate2.status === "incomplete"
      ? a.gate2.missing.map((dimension) => ({
          optionId: a.optionId,
          dimension,
        }))
      : [],
  );

  const eligible = assessments.filter((a) => a.gate1.status === "eligible");
  const flags: ReviewFlag[] = [];
  let top: OptionAssessment[] = [];
  let topScore: number | null = null;
  let foundTradeOffs: TradeOff[] = [];

  if (eligible.length === 0) {
    flags.push("no_eligible_options");
  } else if (eligible.some((a) => a.gate2.status !== "complete")) {
    flags.push("missing_evidence");
  } else {
    const scores = eligible.map((a) => completeScore(a.gate2) as number);
    topScore = Math.max(...scores);
    top = eligible.filter((a) => completeScore(a.gate2) === topScore);
    if (top.length > 1) flags.push("tie");
    if (topScore < config.bands.moderate) flags.push("low_score");
    if (baseline !== null) {
      foundTradeOffs = top
        .filter((a) => a.optionId !== baseline.id)
        .flatMap((a) => tradeOffs(options.find((o) => o.id === a.optionId)!, baseline, config));
      if (foundTradeOffs.length > 0) flags.push("material_trade_off");
    }
  }
  if (baseline === null) flags.push("no_baseline");

  const suggested = top.length > 0 && flags.length === 0 ? top[0]! : null;
  const outcome: Outcome = suggested ? suggested.pathway : "further_review";

  // --- Rationale: outcome, then each option in source order, then each flag.
  const rationale: string[] = [];
  if (suggested && topScore !== null) {
    const band = scoreBand(topScore, config);
    rationale.push(
      suggested.pathway === "retain"
        ? `Retain (status quo) has the highest complete score among eligible options (${topScore}, ${band}); strategic retention is kept.`
        : `Option ${label(suggested.optionId)} suggested for review: highest complete score among eligible options (${topScore}, ${band}). Not an approval.`,
    );
  } else {
    rationale.push("Further review: no option can be suggested yet.");
  }

  for (const a of assessments) {
    const name = label(a.optionId);
    if (a.gate1.status === "restricted" || a.gate1.status === "verification_required") {
      const verb = a.gate1.status === "restricted" ? "restricted" : "needs verification";
      if (a.gate1.blocking.length === 0) {
        rationale.push(`Option ${name} ${verb}: no Gate 1 checks recorded.`);
      }
      for (const c of a.gate1.blocking) {
        rationale.push(`Option ${name} ${verb}: ${c.criterion} = ${c.status} — ${c.reason}`);
      }
    } else if (a.gate2.status === "incomplete") {
      const dims = a.gate2.missing.map((d) => DIMENSION_LABELS[d]).join(", ");
      rationale.push(`Option ${name} cannot be scored: no rating for ${dims}.`);
    } else if (a.gate2.status === "complete") {
      let line = `Option ${name}: eligible for comparative appraisal; scores ${a.gate2.score} (${a.gate2.band})`;
      const diff = a.vsBaseline?.scoreDifference ?? null;
      if (diff !== null) {
        line +=
          diff === 0
            ? ", level with retain (baseline)"
            : `, ${points(Math.abs(diff))} ${diff > 0 ? "above" : "below"} retain (baseline)`;
      }
      rationale.push(`${line}.`);
    }
  }

  for (const flag of flags) {
    switch (flag) {
      case "no_eligible_options":
        rationale.push("No option passed Gate 1.");
        break;
      case "missing_evidence":
        rationale.push("Eligible options cannot be compared until missing ratings are recorded.");
        break;
      case "tie":
        rationale.push(
          `Options ${joinWithAnd(top.map((a) => label(a.optionId)))} tie on ${topScore}; the engine does not choose between tied options.`,
        );
        break;
      case "low_score":
        rationale.push(
          `Top score ${topScore} is below ${config.bands.moderate} (${scoreBand(topScore as number, config)}).`,
        );
        break;
      case "material_trade_off":
        for (const t of foundTradeOffs) {
          rationale.push(
            `Material trade-off: Option ${label(t.optionId)} rates ${t.rating} on ${DIMENSION_LABELS[t.dimension]}, where retain (baseline) rates ${t.baselineRating}.`,
          );
        }
        break;
      case "no_baseline":
        rationale.push("No retain option to compare against.");
        break;
    }
  }

  return {
    parcelId: parcel.id,
    outcome,
    suggestedOptionIds: top.map((a) => a.optionId),
    flags,
    rationale,
    blockingChecks,
    missingEvidence,
    assessments,
    scoringVersion: config.version,
  };
}
