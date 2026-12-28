// Domain types for d.LAND (ARCHITECTURE.md §7).
//
// §7.1 source types are copied exactly from BRIEF.md §6. §7.2 derived types
// are produced by the decision engine and are never stored (D13).
// This file holds types plus the few constant lists that other layers need
// at run time (validation, configuration tests). It has no logic.

// ---------------------------------------------------------------------------
// §7.1 Source types (BRIEF.md §6)
// ---------------------------------------------------------------------------

/** Observed use of the parcel today. Not a recommendation. */
export type Utilisation = "idle" | "underutilised" | "utilised" | "unknown";

/**
 * A pathway an option proposes. Input only: `further_review` is deliberately
 * not a member, because it is only ever an engine output (D7).
 */
export type Pathway = "retain" | "repurpose" | "lease_shared" | "consider_disposal";

export type CheckStatus = "pass" | "fail" | "unknown" | "not_applicable";

export type Evidence = {
  id: string;
  description: string;
  source: string;
  asOf: string | null;
  synthetic: true;
  /**
   * Set together, only on an item made by a land report (ticket 43): the
   * parcel document and the version of it this item cites. Absent otherwise.
   */
  documentId?: string;
  documentVersion?: number;
};

export type Check = {
  criterion: string;
  status: CheckStatus;
  reason: string;
  evidenceIds: string[];
};

/** A 0–5 rating. `null` means unknown, never zero. */
export type Rating = {
  value: 0 | 1 | 2 | 3 | 4 | 5 | null;
  reason: string;
  evidenceIds: string[];
};

export type Dimension =
  | "publicNeed"
  | "fiscalValue"
  | "readiness"
  | "sustainability"
  | "socialBenefit";

export interface Parcel {
  id: string;
  state: string;
  district: string;
  ministry: string;
  areaHa: number;
  utilisation: Utilisation;
  titleStatus: string | null;
  annualHoldingCostMyr: number | null;
  indicativeValueMyr: number | null;
  location: { lat: number; lng: number } | null;
  evidence: Evidence[];
  options: LandOption[];
  /**
   * Set only on an estimated lot (ticket 36, D25): which learning figure it was
   * built from. Absent on the synthetic demonstration parcels.
   */
  estimateOf?: EstimateSource;
  /**
   * The parcel's land record in the mock MyLAND source (ticket 44, D30):
   * `MOCK-<state code>-<nnnnn>`. Only the reference is stored, never the
   * record. Absent when there is none, and always absent on an estimated lot.
   */
  landRecordRef?: string;
  /**
   * The carbon and climate screening (ticket 45, D31): only the conditions
   * with something recorded, and absent when there is none. A missing
   * condition is not assessed, never low. The decision engine never reads it.
   */
  screening?: Partial<Record<ScreeningFactor, ScreeningFinding>>;
}

/** The land and climate conditions a parcel is screened for (ticket 45, D31). */
export type ScreeningFactor =
  | "vegetation"
  | "soil"
  | "drainage"
  | "flood_exposure"
  | "heat"
  | "ecological_value"
  | "surrounding_land_use";

/** How much a condition should weigh when a change of use is considered. */
export type ScreeningLevel = "low" | "moderate" | "high";

export interface ScreeningFinding {
  /** `null` means not assessed: only a reason, and any evidence for it, is recorded. */
  level: ScreeningLevel | null;
  reason: string;
  evidenceIds: string[];
}

/** The learning figures an estimated lot can be built from (ticket 36, D25). */
export type EstimateSource = "kl_idle_figure" | "ptp_idle_figure";

/** Every estimate source, in a fixed order. */
export const ESTIMATE_SOURCES: readonly EstimateSource[] = ["kl_idle_figure", "ptp_idle_figure"];

/** The district an estimated lot shows: its source figures hold no district. */
export const ESTIMATED_DISTRICT = "Not recorded";

export interface LandOption {
  id: string;
  pathway: Pathway;
  checks: Check[];
  ratings: Record<Dimension, Rating>;
  capitalCostMyr: number | null;
  annualNetCostMyr: number | null;
  fundingStatus: "identified" | "unconfirmed" | "not_required";
  risks: string[];
  nonMonetisedImpacts: string[];
  leadAgency: string | null;
  consultedAgencies: string[];
  requiredApprovals: string[];
  nextAction: string;
  reviewDate: string | null;
  /**
   * Likely emissions (ticket 46, D32): only the sources with something
   * recorded, and absent when there is none. A missing source is not assessed,
   * never zero. The decision engine never reads it.
   */
  emissions?: Partial<Record<EmissionSource, EmissionEstimate>>;
  /**
   * Climate resilience benefits in words, such as shade or flood storage
   * (ticket 46). Never in tonnes. Absent when there is none.
   */
  resilienceBenefits?: string[];
  /**
   * The option's main green or interim use (ticket 47, D33). A label, not a
   * pathway: the decision engine never reads it. Absent when nobody has
   * labelled the option, and always absent on `consider_disposal`.
   */
  greenUse?: GreenUse;
}

/** A green or interim use an option can be labelled with (ticket 47, D33). */
export type GreenUse = "green_space" | "flood_retention" | "green_corridor" | "habitat" | "temporary_community";

/** Where an option's likely emissions come from (ticket 46, D32). */
export type EmissionSource = "land_clearing" | "construction" | "infrastructure" | "operations";

export interface EmissionEstimate {
  /**
   * Tonnes of CO2 equivalent: a year for operations, one-off for the others.
   * `null` means not assessed: only a reason, and any evidence for it, is recorded.
   */
  tonnesCo2e: number | null;
  reason: string;
  evidenceIds: string[];
}

export type FundingStatus = LandOption["fundingStatus"];

// Record<Union, true> forces every member to be listed exactly once, so the
// lists below cannot drift from the union types above.
const DIMENSION_KEYS: Record<Dimension, true> = {
  publicNeed: true,
  fiscalValue: true,
  readiness: true,
  sustainability: true,
  socialBenefit: true,
};
/** Every Dimension, in display order. */
export const DIMENSIONS = Object.keys(DIMENSION_KEYS) as readonly Dimension[];

const PATHWAY_KEYS: Record<Pathway, true> = {
  retain: true,
  repurpose: true,
  lease_shared: true,
  consider_disposal: true,
};
/** Every input Pathway. Does not include `further_review`. */
export const PATHWAYS = Object.keys(PATHWAY_KEYS) as readonly Pathway[];

const SCREENING_FACTOR_KEYS: Record<ScreeningFactor, true> = {
  vegetation: true,
  soil: true,
  drainage: true,
  flood_exposure: true,
  heat: true,
  ecological_value: true,
  surrounding_land_use: true,
};
/** Every ScreeningFactor, in display order. */
export const SCREENING_FACTORS = Object.keys(SCREENING_FACTOR_KEYS) as readonly ScreeningFactor[];

const SCREENING_LEVEL_KEYS: Record<ScreeningLevel, true> = { low: true, moderate: true, high: true };
/** Every ScreeningLevel. "Not assessed" is `null`, not a level. */
export const SCREENING_LEVELS = Object.keys(SCREENING_LEVEL_KEYS) as readonly ScreeningLevel[];

const EMISSION_SOURCE_KEYS: Record<EmissionSource, true> = {
  land_clearing: true,
  construction: true,
  infrastructure: true,
  operations: true,
};
/** Every EmissionSource, in display order: the one-off sources, then yearly operations. */
export const EMISSION_SOURCES = Object.keys(EMISSION_SOURCE_KEYS) as readonly EmissionSource[];

const GREEN_USE_KEYS: Record<GreenUse, true> = {
  green_space: true,
  flood_retention: true,
  green_corridor: true,
  habitat: true,
  temporary_community: true,
};
/** Every GreenUse, in display order. No label is an absent field, not a value. */
export const GREEN_USES = Object.keys(GREEN_USE_KEYS) as readonly GreenUse[];

/** The largest estimate, in tonnes of CO2 equivalent, to catch a slip of the keyboard (ticket 46). */
export const EMISSION_TONNES_MAX = 1_000_000;
/** Most climate resilience benefits on one option, and the longest one, in characters (ticket 46). */
export const RESILIENCE_BENEFITS_MAX = 20;
export const RESILIENCE_BENEFIT_TEXT_MAX = 500;

// ---------------------------------------------------------------------------
// §7.2 Derived (output) types
// ---------------------------------------------------------------------------

export type Gate1Status = "eligible" | "restricted" | "verification_required";

export interface Gate1Result {
  status: Gate1Status;
  /** Fails (restricted) or unknowns (verification_required). Empty when eligible. */
  blocking: Check[];
  /** All checks, for display with their evidence. */
  checks: Check[];
}

export interface DimensionContribution {
  dimension: Dimension;
  /** For example 25. */
  weight: number;
  rating: Rating["value"];
  /** weight × rating / ratingMax, or null if the rating is unknown. */
  points: number | null;
  reason: string;
  evidenceIds: string[];
}

export type ScoreBand = "high" | "moderate" | "low";

/**
 * Gate 2 as a discriminated union (D8): only the `complete` variant has a
 * score, and an option that did not pass Gate 1 can only be `not_assessed`.
 */
export type Gate2Result =
  | { status: "not_assessed"; reason: "gate1_not_eligible" }
  | { status: "incomplete"; contributions: DimensionContribution[]; missing: Dimension[] }
  | { status: "complete"; contributions: DimensionContribution[]; score: number; band: ScoreBand };

export interface Gate3Result {
  leadAgency: string | null;
  consultedAgencies: string[];
  requiredApprovals: string[];
  nextAction: string;
  reviewDate: string | null;
  /** Always present: authorisation is outside the MVP. */
  advisoryNotice: string;
}

/** One option's side of a baseline comparison (§8.4). */
export interface BaselineSide {
  optionId: string;
  pathway: Pathway;
  /** null unless the option's Gate 2 result is complete. */
  score: number | null;
  /** Indicative / modelled. Never presented as savings. */
  capitalCostMyr: number | null;
  /** Indicative / modelled; may be negative. Never presented as savings. */
  annualNetCostMyr: number | null;
  fundingStatus: FundingStatus;
  risks: string[];
  /** Listed separately and never converted into money. */
  nonMonetisedImpacts: string[];
}

/**
 * A non-retain option compared with the parcel's `retain` option, the status
 * quo (§8.4). Both sides are shown in full rather than netted off.
 */
export interface BaselineComparison {
  baselineOptionId: string;
  /** option score − baseline score, or null unless both scores are complete. */
  scoreDifference: number | null;
  option: BaselineSide;
  baseline: BaselineSide;
}

export interface OptionAssessment {
  optionId: string;
  pathway: Pathway;
  gate1: Gate1Result;
  gate2: Gate2Result;
  gate3: Gate3Result;
  /** null for the retain option itself, or when the parcel has no retain option. */
  vsBaseline: BaselineComparison | null;
}

export type ReviewFlag =
  | "no_eligible_options"
  | "missing_evidence"
  | "tie"
  | "low_score"
  | "material_trade_off"
  | "no_baseline";

/** A parcel outcome. `further_review` exists only here, never as an input. */
export type Outcome = Pathway | "further_review";

export interface ParcelRecommendation {
  parcelId: string;
  outcome: Outcome;
  /** Empty or one ID; two or more IDs mean a tie. */
  suggestedOptionIds: string[];
  flags: ReviewFlag[];
  /** Human-readable reasons from fixed templates, in order. */
  rationale: string[];
  blockingChecks: { optionId: string; check: Check }[];
  missingEvidence: { optionId: string; dimension: Dimension }[];
  assessments: OptionAssessment[];
  scoringVersion: string;
}

// ---------------------------------------------------------------------------
// Action tracker (§9.2 `action_rows`, §10.4)
// ---------------------------------------------------------------------------

/** Simulated workflow status. There is deliberately no `approved` value (D7). */
export type ApprovalStatus = "not_started" | "in_consultation" | "pending_approval" | "on_hold";

const APPROVAL_STATUS_KEYS: Record<ApprovalStatus, true> = {
  not_started: true,
  in_consultation: true,
  pending_approval: true,
  on_hold: true,
};
/** Every ApprovalStatus, in workflow order. */
export const APPROVAL_STATUSES = Object.keys(APPROVAL_STATUS_KEYS) as readonly ApprovalStatus[];

/**
 * One row of the action tracker, one per parcel. Matches the `action_rows`
 * table. Default rows are computed from Gate 3 and never stored.
 */
export interface ActionRow {
  parcelId: string;
  responsibleAgency: string;
  nextAction: string;
  approvalStatus: ApprovalStatus;
  /** ISO date (YYYY-MM-DD), or null if none is set. */
  dueDate: string | null;
  reviewTrigger: string;
  /** Optimistic-concurrency version. 0 for a default row that was never saved. */
  version: number;
  /** ISO timestamp of the last save, or null for a default row that was never saved. */
  updatedAt: string | null;
}
