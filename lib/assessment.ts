import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { DIMENSION_LABELS, recommendParcel } from "./decision-engine";
import { formatDate, formatHectares, formatMyr } from "./format";
import { greenUseLabel } from "./green-use";
import { OUTCOME_LABELS, RISK_KINDS, RISK_KIND_LABELS, UTILISATION_LABELS, optionLabel, type RiskKind } from "./overview";
import type {
  Check,
  CheckStatus,
  Dimension,
  Evidence,
  Gate1Status,
  Gate3Result,
  LandOption,
  OptionAssessment,
  Outcome,
  Parcel,
  ParcelRecommendation,
  Pathway,
  Rating,
  ScoreBand,
} from "./types";

// Data for the assessment screen (ticket 16; ARCHITECTURE.md §8, §10.2, D8).
//
// The server loads one parcel and runs `recommendParcel`. This module turns
// the result into a serialisable `AssessmentView`: every option's three gates
// with their evidence, the decision summary and the page's header facts. Every
// sentence is built from the engine's result, the scoring configuration and the
// data's own strings: nothing is hard-coded per parcel. A score is only ever
// read from a `complete` Gate 2 result, so a blocked option can never show one.

/** URL parameter: the option shown in detail. */
export const OPTION_PARAM = "option";
/** URL parameter: comma-separated IDs of options left out of the picker. */
export const HIDE_PARAM = "hide";

export const CHECK_STATUS_LABELS: Readonly<Record<CheckStatus, string>> = {
  pass: "Pass",
  fail: "Fail",
  unknown: "Unknown",
  not_applicable: "Not applicable",
};

export const GATE1_STATUS_LABELS: Readonly<Record<Gate1Status, string>> = {
  eligible: "Eligible",
  restricted: "Restricted",
  verification_required: "Verification required",
};

export const BAND_LABELS: Readonly<Record<ScoreBand, string>> = {
  high: "High",
  moderate: "Moderate",
  low: "Low",
};

/** One evidence ID cited by a check or rating, resolved against the parcel's evidence. */
export interface EvidenceRef {
  id: string;
  /** Null when the parcel holds no evidence with this ID. */
  description: string | null;
  source: string | null;
  asOf: string | null;
  /** The document version a land report linked this item to (ticket 43), or null. */
  document: { id: string; version: number } | null;
}

export interface CheckRow {
  criterion: string;
  status: CheckStatus;
  reason: string;
  evidence: EvidenceRef[];
}

export interface ContributionRow {
  dimension: Dimension;
  label: string;
  weight: number;
  rating: Rating["value"];
  /** Null when the rating is unknown. */
  points: number | null;
  reason: string;
  evidence: EvidenceRef[];
}

export type Gate2View =
  | { status: "complete"; score: number; band: ScoreBand; contributions: ContributionRow[] }
  | { status: "incomplete"; contributions: ContributionRow[]; missing: string[] }
  /** Ratings on file are shown for transparency only; no total is ever computed (D8). */
  | { status: "not_assessed"; ratingsOnFile: ContributionRow[] };

export interface Gate1View {
  status: Gate1Status;
  /** "Eligible for comparative appraisal · not a legal approval", "Restricted", … */
  label: string;
  note: string;
  checks: CheckRow[];
}

export interface Gate3View extends Gate3Result {
  heading: string;
  note: string;
  /** Blocking Gate 1 checks to resolve first; empty for an eligible option. */
  toResolve: string[];
}

export interface OptionView {
  id: string;
  /** "Retain (baseline)", "Repurpose", … (option ID added when pathways repeat). */
  label: string;
  pathway: Pathway;
  /** The green or interim use in words, or null without a label (ticket 47). */
  greenUse: string | null;
  isBaseline: boolean;
  isSuggested: boolean;
  /** The option's next action, as a one-line description. */
  detail: string;
  gate1: Gate1View;
  gate2: Gate2View;
  /** "79 · high", "Incomplete" or "Not assessed". */
  gate2Summary: string;
  gate3: Gate3View;
}

export interface BlockedAlert {
  heading: string;
  items: string[];
}

export type DecisionSummary =
  | {
      kind: "suggested";
      heading: string;
      lead: string;
      rationale: string[];
      uncertainties: string[];
      reviewTriggers: string[];
    }
  | {
      kind: "further_review";
      heading: string;
      flags: { kind: RiskKind; label: string }[];
      rationale: string[];
      reviewTriggers: string[];
    };

export interface AssessmentView {
  parcelId: string;
  /** "Petaling, Selangor · KPM · 4.2 ha · Idle · Holding cost RM 86,000 a year". */
  facts: string;
  scoringVersion: string;
  outcome: Outcome;
  outcomeLabel: string;
  options: OptionView[];
  /** The option shown in detail when the URL names none. Null only with no options. */
  defaultOptionId: string | null;
  /** Shown above the options when the parcel goes to further review with options blocked at Gate 1. */
  blockedAlert: BlockedAlert | null;
  summary: DecisionSummary;
  /** "75–100 high · 50–74 moderate · under 50 low". */
  bandsText: string;
}

/** Evidence IDs resolved against the parcel's evidence. Also used by the climate screening panel (ticket 45). */
export function evidenceRefs(ids: readonly string[], evidence: readonly Evidence[]): EvidenceRef[] {
  return ids.map((id) => {
    const e = evidence.find((x) => x.id === id);
    const document = e?.documentId !== undefined && e.documentVersion !== undefined ? { id: e.documentId, version: e.documentVersion } : null;
    return { id, description: e?.description ?? null, source: e?.source ?? null, asOf: e?.asOf ?? null, document };
  });
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function gate1View(a: OptionAssessment, evidence: readonly Evidence[]): Gate1View {
  const checks = a.gate1.checks.map((c) => ({
    criterion: c.criterion,
    status: c.status,
    reason: c.reason,
    evidence: evidenceRefs(c.evidenceIds, evidence),
  }));
  const fails = a.gate1.checks.filter((c) => c.status === "fail").length;
  const unknowns = a.gate1.checks.filter((c) => c.status === "unknown").length;
  switch (a.gate1.status) {
    case "eligible":
      return {
        status: "eligible",
        label: "Eligible for comparative appraisal · not a legal approval",
        note: "Any fail restricts the option. Any unresolved unknown requires verification. A score can never override this gate.",
        checks,
      };
    case "restricted":
      return {
        status: "restricted",
        label: GATE1_STATUS_LABELS.restricted,
        note: `${plural(fails, "fail")}${unknowns > 0 ? ` and ${unknowns} unknown` : ""}. The option is restricted and cannot be suggested.`,
        checks,
      };
    case "verification_required":
      return {
        status: "verification_required",
        label: GATE1_STATUS_LABELS.verification_required,
        note:
          checks.length === 0
            ? "No Gate 1 checks recorded. An option cannot pass a gate that has not been checked."
            : `${unknowns} unknown. The option cannot be suggested until ${unknowns === 1 ? "it is" : "they are"} verified.`,
        checks,
      };
  }
}

function ratingsOnFile(option: LandOption, evidence: readonly Evidence[], config: ScoringConfig): ContributionRow[] {
  // The ratings on file of an option Gate 2 did not assess. Points stay null:
  // no contribution or total is computed for a blocked option (D8).
  return (Object.keys(config.weights) as Dimension[]).map((dimension) => {
    const rating = option.ratings[dimension];
    return {
      dimension,
      label: DIMENSION_LABELS[dimension],
      weight: config.weights[dimension],
      rating: rating.value,
      points: null,
      reason: rating.reason,
      evidence: evidenceRefs(rating.evidenceIds, evidence),
    };
  });
}

function gate2View(a: OptionAssessment, option: LandOption, evidence: readonly Evidence[], config: ScoringConfig): Gate2View {
  const g = a.gate2;
  if (g.status === "not_assessed") {
    return { status: "not_assessed", ratingsOnFile: ratingsOnFile(option, evidence, config) };
  }
  const contributions = g.contributions.map((c) => ({
    dimension: c.dimension,
    label: DIMENSION_LABELS[c.dimension],
    weight: c.weight,
    rating: c.rating,
    points: c.points,
    reason: c.reason,
    evidence: evidenceRefs(c.evidenceIds, evidence),
  }));
  if (g.status === "incomplete") {
    return { status: "incomplete", contributions, missing: g.missing.map((d) => DIMENSION_LABELS[d]) };
  }
  return { status: "complete", score: g.score, band: g.band, contributions };
}

function gate2Summary(g: Gate2View): string {
  if (g.status === "complete") return `${g.score} · ${g.band}`;
  return g.status === "incomplete" ? "Incomplete" : "Not assessed";
}

function checkLine(check: Check): string {
  return `${check.criterion}: ${check.reason}`;
}

function gate3View(a: OptionAssessment): Gate3View {
  const eligible = a.gate1.status === "eligible";
  return {
    ...a.gate3,
    heading: eligible ? "Gate 3 · Who can authorise implementation?" : "Gate 3 · Who resolves the blocking issues?",
    note: eligible
      ? "Responsibilities are indicative. All real authorisation happens outside this prototype."
      : "Responsibilities are indicative. No implementation can be authorised until Gate 1 is resolved.",
    toResolve: a.gate1.status === "eligible" ? [] : a.gate1.blocking.map(checkLine),
  };
}

/**
 * The option shown in detail by default: the suggested option; otherwise the
 * first option blocked at Gate 1 (it explains why nothing is suggested);
 * otherwise the first option that cannot be scored; otherwise the first option
 * suggested for review (for example one side of a tie); otherwise the first.
 */
export function defaultOptionId(recommendation: ParcelRecommendation): string | null {
  const { assessments, outcome, suggestedOptionIds } = recommendation;
  if (outcome !== "further_review" && suggestedOptionIds.length > 0) return suggestedOptionIds[0]!;
  const blocked = assessments.find((a) => a.gate1.status !== "eligible");
  if (blocked) return blocked.optionId;
  const incomplete = assessments.find((a) => a.gate2.status === "incomplete");
  if (incomplete) return incomplete.optionId;
  return suggestedOptionIds[0] ?? assessments[0]?.optionId ?? null;
}

/**
 * The option to show: the requested one if it exists and is not hidden;
 * otherwise the default if it is not hidden; otherwise the first visible
 * option. Null when every option is hidden (the picker never allows that).
 */
export function selectOption(
  optionIds: readonly string[],
  hidden: ReadonlySet<string>,
  requestedId: string | null,
  fallbackId: string | null,
): string | null {
  const visible = optionIds.filter((id) => !hidden.has(id));
  if (requestedId !== null && visible.includes(requestedId)) return requestedId;
  if (fallbackId !== null && visible.includes(fallbackId)) return fallbackId;
  return visible[0] ?? null;
}

/**
 * Reads the hidden option IDs from the URL. Unknown IDs are dropped, and if
 * the list would hide every option it is ignored, so one option always shows.
 */
export function parseHidden(value: string | null, optionIds: readonly string[]): Set<string> {
  if (!value) return new Set();
  const hidden = new Set(value.split(",").filter((id) => optionIds.includes(id)));
  return hidden.size >= optionIds.length ? new Set() : hidden;
}

/** The query string for a picker state, keeping parameters in a stable order. */
export function assessmentQuery(optionId: string | null, hidden: ReadonlySet<string>, optionIds: readonly string[]): string {
  const params = new URLSearchParams();
  if (optionId !== null) params.set(OPTION_PARAM, optionId);
  const hiddenIds = optionIds.filter((id) => hidden.has(id));
  if (hiddenIds.length > 0) params.set(HIDE_PARAM, hiddenIds.join(","));
  return params.toString();
}

function bandsText(config: ScoringConfig): string {
  const { high, moderate } = config.bands;
  return `${high}–100 high · ${moderate}–${high - 1} moderate · under ${moderate} low`;
}

/** Uncertainties of the suggested option: its risks, modelled costs and funding. */
function uncertainties(option: LandOption): string[] {
  const lines = [...option.risks];
  lines.push(
    option.capitalCostMyr === null
      ? "Capital cost not recorded."
      : `Capital cost of ${formatMyr(option.capitalCostMyr)} is indicative / modelled.`,
  );
  lines.push(
    option.annualNetCostMyr === null
      ? "Annual net cost not recorded."
      : `Annual net cost of ${formatMyr(option.annualNetCostMyr)} is indicative / modelled.`,
  );
  if (option.fundingStatus === "unconfirmed") lines.push("Funding is unconfirmed.");
  if (option.fundingStatus === "identified") lines.push("Funding is identified (simulated), not committed.");
  return lines;
}

const EVIDENCE_TRIGGER = "Any change to a Gate 1 check or to the evidence behind a rating.";

/** Review triggers for the suggested option: its review date and funding. */
function suggestedTriggers(option: LandOption): string[] {
  const lines: string[] = [];
  if (option.fundingStatus === "unconfirmed") {
    lines.push(
      option.reviewDate ? `Funding not confirmed by ${formatDate(option.reviewDate)}.` : "Funding not yet confirmed.",
    );
  }
  lines.push(option.reviewDate ? `Review date ${formatDate(option.reviewDate)}.` : "Review date not recorded.");
  lines.push(EVIDENCE_TRIGGER);
  return lines;
}

/** Review triggers for further review: each blocking check and missing rating resolved, then the earliest review date. */
function furtherReviewTriggers(parcel: Parcel, r: ParcelRecommendation): string[] {
  const label = (id: string) => optionLabel(parcel.options, id);
  const lines = new Set<string>();
  for (const { optionId, check } of r.blockingChecks) {
    lines.add(`${label(optionId)}: ${check.criterion} ${check.status === "fail" ? "resolved" : "verified"}.`);
  }
  for (const a of r.assessments) {
    if (a.gate1.status === "verification_required" && a.gate1.checks.length === 0) {
      lines.add(`${label(a.optionId)}: Gate 1 checks recorded.`);
    }
  }
  for (const { optionId, dimension } of r.missingEvidence) {
    lines.add(`${label(optionId)}: ${DIMENSION_LABELS[dimension]} rating recorded.`);
  }
  if (r.flags.includes("tie")) lines.add("Tied options weighed by the responsible agencies; the engine does not choose.");
  const dates = parcel.options.flatMap((o) => (o.reviewDate ? [o.reviewDate] : [])).sort();
  lines.add(dates.length > 0 ? `Review date ${formatDate(dates[0]!)}.` : "Review date not recorded.");
  lines.add(EVIDENCE_TRIGGER);
  return [...lines];
}

/** Flags shown on a further-review summary, in Overview risk order. */
function summaryFlags(r: ParcelRecommendation): { kind: RiskKind; label: string }[] {
  const kinds = new Set<RiskKind>(r.flags);
  if (r.assessments.some((a) => a.gate1.status === "restricted")) kinds.add("restricted");
  if (r.assessments.some((a) => a.gate1.status === "verification_required")) kinds.add("verification_required");
  // A parcel with no eligible option already shows why through its Gate 1 flags.
  if (kinds.has("restricted") || kinds.has("verification_required")) kinds.delete("no_eligible_options");
  return RISK_KINDS.filter((k) => kinds.has(k)).map((kind) => ({ kind, label: RISK_KIND_LABELS[kind] }));
}

function blockedAlert(parcel: Parcel, r: ParcelRecommendation): BlockedAlert | null {
  if (r.outcome !== "further_review") return null;
  const blocked = r.assessments.filter((a) => a.gate1.status !== "eligible");
  if (blocked.length === 0) return null;
  const label = (id: string) => optionLabel(parcel.options, id);
  const items = blocked.flatMap((a) =>
    a.gate1.blocking.length === 0
      ? [`${label(a.optionId)}: no Gate 1 checks recorded.`]
      : a.gate1.blocking.map(
          (c) => `${label(a.optionId)}: ${c.criterion} ${CHECK_STATUS_LABELS[c.status].toLowerCase()} — ${c.reason}`,
        ),
  );
  const heading =
    blocked.length === r.assessments.length
      ? "Every option is blocked at Gate 1. A score cannot override Gate 1."
      : `${plural(blocked.length, "option")} blocked at Gate 1. A score cannot override Gate 1.`;
  return { heading, items };
}

function summary(parcel: Parcel, r: ParcelRecommendation, options: readonly OptionView[]): DecisionSummary {
  const suggested = r.outcome !== "further_review" ? options.find((o) => o.isSuggested) : undefined;
  if (suggested) {
    const option = parcel.options.find((o) => o.id === suggested.id)!;
    const name = suggested.pathway === "retain" ? "Retain (strategic retention)" : optionLabel(parcel.options, suggested.id);
    return {
      kind: "suggested",
      heading: `Suggested for review: ${name}`,
      lead: r.rationale[0] ?? "",
      rationale: r.rationale.slice(1),
      uncertainties: uncertainties(option),
      reviewTriggers: suggestedTriggers(option),
    };
  }
  return {
    kind: "further_review",
    heading: r.rationale[0] ?? "Further review: no option can be suggested yet.",
    flags: summaryFlags(r),
    rationale: r.rationale.slice(1),
    reviewTriggers: furtherReviewTriggers(parcel, r),
  };
}

/** Everything the assessment screen shows for one parcel. Runs the engine once. Pure. */
export function buildAssessmentView(parcel: Parcel, config: ScoringConfig = SCORING_CONFIG): AssessmentView {
  return assessmentViewFrom(parcel, recommendParcel(parcel, config), config);
}

/**
 * The assessment view built from a recommendation already computed for this
 * parcel with this configuration, so a screen that also needs the engine's
 * raw result (the scenarios screen) runs the engine only once. Pure.
 */
export function assessmentViewFrom(parcel: Parcel, r: ParcelRecommendation, config: ScoringConfig = SCORING_CONFIG): AssessmentView {
  const baselineId = parcel.options.find((o) => o.pathway === "retain")?.id ?? null;

  const options: OptionView[] = parcel.options.map((option) => {
    const a = r.assessments.find((x) => x.optionId === option.id)!;
    const gate2 = gate2View(a, option, parcel.evidence, config);
    const isBaseline = option.id === baselineId;
    const label = optionLabel(parcel.options, option.id);
    return {
      id: option.id,
      label: isBaseline ? `${label} (baseline)` : label,
      pathway: option.pathway,
      greenUse: greenUseLabel(option),
      isBaseline,
      isSuggested: r.suggestedOptionIds.includes(option.id),
      detail: option.nextAction,
      gate1: gate1View(a, parcel.evidence),
      gate2,
      gate2Summary: gate2Summary(gate2),
      gate3: gate3View(a),
    };
  });

  const holding =
    parcel.annualHoldingCostMyr === null
      ? "Holding cost not recorded"
      : `Holding cost ${formatMyr(parcel.annualHoldingCostMyr)} a year`;

  return {
    parcelId: parcel.id,
    facts: [
      `${parcel.district}, ${parcel.state}`,
      parcel.ministry,
      formatHectares(parcel.areaHa),
      UTILISATION_LABELS[parcel.utilisation],
      holding,
    ].join(" · "),
    scoringVersion: r.scoringVersion,
    outcome: r.outcome,
    outcomeLabel: OUTCOME_LABELS[r.outcome],
    options,
    defaultOptionId: defaultOptionId(r),
    blockedAlert: blockedAlert(parcel, r),
    summary: summary(parcel, r, options),
    bandsText: bandsText(config),
  };
}
