import { assessmentViewFrom, evidenceRefs, GATE1_STATUS_LABELS, type DecisionSummary, type EvidenceRef } from "./assessment";
import { compareEmissions, emissionsOf, type EmissionRow } from "./carbon";
import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { COST_BASIS_LABEL, DIMENSION_LABELS, recommendParcel } from "./decision-engine";
import { formatMyr, NOT_RECORDED } from "./format";
import { greenUseLabel } from "./green-use";
import { optionLabel } from "./overview";
import type { BaselineSide, EmissionSource, FundingStatus, Gate1Status, LandOption, OptionAssessment, Outcome, Parcel } from "./types";

// Data for the scenarios screen (ticket 17; ARCHITECTURE.md §8.4, §10.2).
//
// The server loads one parcel and runs the engine once. Every option is set
// against the parcel's retain option (the baseline) through the engine's
// `vsBaseline`. A score difference is only shown when both scores are
// complete; a blocked option still shows its costs, funding, risks and
// non-monetised impacts, but never a score. Costs are labelled indicative /
// modelled, and non-monetised impacts are listed, never converted to money.
// Nothing here is hard-coded per parcel.
//
// Ticket 46 (D32) adds each option's likely emissions against the baseline's.
// They come from lib/carbon.ts, not from the engine, and change no result.

export const FUNDING_LABELS: Readonly<Record<FundingStatus, string>> = {
  identified: "Identified (simulated)",
  unconfirmed: "Unconfirmed",
  not_required: "Not required",
};

/** "indicative / modelled", for row labels and notes. */
export const COST_BASIS = COST_BASIS_LABEL.toLowerCase();

/** How a column is set apart in the table. */
export type ColumnTone = "baseline" | "suggested" | "blocked" | "other";

/** The option's score against the baseline's. */
export type BaselineDeltaView =
  | { kind: "baseline" }
  | { kind: "difference"; points: number }
  | { kind: "not_compared"; reason: string }
  | { kind: "no_baseline" };

export interface ScenarioColumn {
  id: string;
  /** "Retain", "Repurpose", … (option ID added when pathways repeat). */
  name: string;
  /** The green or interim use in words, or null without a label (ticket 47). */
  greenUse: string | null;
  /** "Baseline", "Suggested for review", "Alternative", "Restricted", … */
  kicker: string;
  tone: ColumnTone;
  isBaseline: boolean;
  gate1Status: Gate1Status;
  /** "Eligible", or "Restricted: Title conditions". */
  gate1: string;
  /** "79 · high", "Incomplete: Sustainability not rated", "Not assessed: blocked at Gate 1". */
  gate2: string;
  delta: BaselineDeltaView;
  capitalCost: string;
  annualNetCost: string;
  funding: string;
  risks: string[];
  nonMonetisedImpacts: string[];
  /** Likely emissions against the baseline's, one row per source (ticket 46). */
  emissions: EmissionRow[];
  /** What is recorded behind each source, one per source. A blank reason means nothing is recorded. */
  emissionSources: { source: EmissionSource; reason: string; evidence: EvidenceRef[] }[];
  /** Climate resilience benefits, in words (ticket 46). */
  resilienceBenefits: string[];
}

export interface Highlight {
  label: string;
  value: string;
  note: string;
}

export interface WatchList {
  title: string;
  items: string[];
}

export interface ScenariosView {
  parcelId: string;
  /** Same header facts as the assessment screen. */
  facts: string;
  scoringVersion: string;
  outcome: Outcome;
  /** Baseline first, then the other options in source order. */
  columns: ScenarioColumn[];
  /** Null when the parcel has no retain option (`no_baseline`). */
  baselineId: string | null;
  highlights: Highlight[];
  /** One sentence per option blocked at Gate 1, shown under the table. */
  blockedNotes: string[];
  /** Future uncertainties and review triggers, from the decision summary. */
  watch: WatchList[];
}

/** "+30 points", "-5 points", "0 points". */
export function formatPoints(points: number): string {
  const sign = points > 0 ? "+" : points < 0 ? "-" : "";
  const abs = Math.abs(points);
  return `${sign}${abs} ${abs === 1 ? "point" : "points"}`;
}

/** "RM 120,000 a year", "-RM 95,000 a year (net income)" or "Not recorded". */
export function formatAnnualNetCost(value: number | null): string {
  if (value === null) return NOT_RECORDED;
  return value < 0 ? `${formatMyr(value)} a year (net income)` : `${formatMyr(value)} a year`;
}

function sideOf(option: LandOption): BaselineSide {
  return {
    optionId: option.id,
    pathway: option.pathway,
    score: null,
    capitalCostMyr: option.capitalCostMyr,
    annualNetCostMyr: option.annualNetCostMyr,
    fundingStatus: option.fundingStatus,
    risks: [...option.risks],
    nonMonetisedImpacts: [...option.nonMonetisedImpacts],
  };
}

function gate1Text(a: OptionAssessment): string {
  const label = GATE1_STATUS_LABELS[a.gate1.status];
  if (a.gate1.status === "eligible") return label;
  if (a.gate1.blocking.length === 0) return `${label}: no Gate 1 checks recorded`;
  return `${label}: ${[...new Set(a.gate1.blocking.map((c) => c.criterion))].join(", ")}`;
}

function gate2Text(a: OptionAssessment): string {
  const g = a.gate2;
  if (g.status === "complete") return `${g.score} · ${g.band}`;
  if (g.status === "not_assessed") return "Not assessed: blocked at Gate 1";
  return `Incomplete: ${g.missing.map((d) => DIMENSION_LABELS[d]).join(", ")} not rated`;
}

function deltaOf(a: OptionAssessment, isBaseline: boolean, baseline: OptionAssessment | null): BaselineDeltaView {
  if (isBaseline) return { kind: "baseline" };
  if (baseline === null || a.vsBaseline === null) return { kind: "no_baseline" };
  if (a.vsBaseline.scoreDifference !== null) return { kind: "difference", points: a.vsBaseline.scoreDifference };
  if (a.vsBaseline.option.score === null) {
    return {
      kind: "not_compared",
      reason: a.gate2.status === "not_assessed" ? "Not compared: blocked at Gate 1" : "Not compared: score incomplete",
    };
  }
  return { kind: "not_compared", reason: "Not compared: baseline score incomplete" };
}

function kickerOf(a: OptionAssessment, isBaseline: boolean, isSuggested: boolean, outcome: Outcome): { kicker: string; tone: ColumnTone } {
  const suggested = isSuggested && outcome !== "further_review";
  if (isBaseline) return { kicker: suggested ? "Baseline · suggested for review" : "Baseline", tone: "baseline" };
  if (a.gate1.status !== "eligible") return { kicker: GATE1_STATUS_LABELS[a.gate1.status], tone: "blocked" };
  if (suggested) return { kicker: "Suggested for review", tone: "suggested" };
  if (isSuggested) return { kicker: "Top score · further review", tone: "other" };
  return { kicker: "Alternative", tone: "other" };
}

function blockedNote(name: string, a: OptionAssessment): string {
  const why =
    a.gate1.blocking.length === 0
      ? "no Gate 1 checks recorded"
      : a.gate1.blocking.map((c) => `${c.criterion}: ${c.reason.replace(/\.$/, "")}`).join("; ");
  const state = a.gate1.status === "restricted" ? "restricted" : "awaiting verification";
  return `${name} is ${state} at Gate 1 (${why}), so it has no score and no score difference. Its costs, funding, risks and impacts are still shown.`;
}

function highlights(columns: readonly ScenarioColumn[], assessments: readonly OptionAssessment[], baselineId: string | null, parcel: Parcel): Highlight[] {
  const scored = assessments.flatMap((a) =>
    a.gate1.status === "eligible" && a.gate2.status === "complete" ? [{ a, score: a.gate2.score }] : [],
  );
  const best = scored.length > 0 ? Math.max(...scored.map((s) => s.score)) : null;
  const tops = best === null ? [] : scored.filter((s) => s.score === best).map((s) => s.a);
  const column = (id: string) => columns.find((c) => c.id === id)!;
  const baseline = baselineId === null ? null : column(baselineId);

  // 1. Highest eligible score, and its difference from retain.
  let first: Highlight;
  if (tops.length === 0) {
    first = { label: "Highest eligible score", value: "None", note: "No eligible option has a complete score yet." };
  } else {
    const names = tops.map((a) => column(a.optionId).name);
    const nonBaseline = tops.find((a) => a.optionId !== baselineId);
    let note: string;
    if (tops.length > 1) note = "Tied: the engine does not choose between them.";
    else if (nonBaseline === undefined) note = "Retain (the baseline) scores highest.";
    else {
      const delta = column(nonBaseline.optionId).delta;
      note =
        delta.kind === "difference"
          ? delta.points === 0
            ? "Level with retain."
            : `${formatPoints(delta.points)} against retain.`
          : delta.kind === "no_baseline"
            ? "No retain option to compare against."
            : "Retain has no complete score to compare against.";
    }
    first = { label: "Highest eligible score", value: `${names.join(" and ")} · ${best}`, note };
  }

  // 2. Main trade-off: what the top option asks for up front, and its funding.
  let second: Highlight;
  // The first top option that is not the baseline (retain needs no outlay).
  const top = tops.find((a) => a.optionId !== baselineId);
  if (tops.length === 0) {
    second = { label: "Main trade-off", value: "Not compared", note: "No eligible option has a complete score yet." };
  } else if (top === undefined) {
    second = { label: "Main trade-off", value: "None against retain", note: "No other eligible option scores higher than retain." };
  } else {
    const c = column(top.optionId);
    const option = parcel.options.find((o) => o.id === top.optionId)!;
    second = {
      label: "Main trade-off",
      value: option.capitalCostMyr === null ? "Capital cost not recorded" : `${c.capitalCost} capital`,
      note: `Funding ${FUNDING_LABELS[option.fundingStatus].toLowerCase()} for ${c.name}${tops.length > 1 ? " (one of the tied options)" : ""}.`,
    };
  }

  // 3. What keeping the land as it is costs.
  const third: Highlight =
    baseline === null
      ? { label: "Cost of keeping (retain)", value: "No baseline", note: "No retain option is recorded for this parcel." }
      : {
          label: "Cost of keeping (retain)",
          value: baseline.annualNetCost,
          note: `Retain score: ${baseline.gate2}.`,
        };

  return [first, second, third];
}

function watchLists(summary: DecisionSummary): WatchList[] {
  if (summary.kind === "suggested") {
    return [
      { title: "Uncertainties", items: summary.uncertainties },
      { title: "Review triggers", items: summary.reviewTriggers },
    ];
  }
  return [{ title: "Review triggers", items: summary.reviewTriggers }];
}

/** Everything the scenarios screen shows for one parcel. Runs the engine once. Pure. */
export function buildScenariosView(parcel: Parcel, config: ScoringConfig = SCORING_CONFIG): ScenariosView {
  const r = recommendParcel(parcel, config);
  const assessment = assessmentViewFrom(parcel, r, config);
  const baselineOption = parcel.options.find((o) => o.pathway === "retain") ?? null;
  const baselineId = baselineOption?.id ?? null;
  const baselineAssessment = r.assessments.find((a) => a.optionId === baselineId) ?? null;

  const ordered = baselineOption === null ? parcel.options : [baselineOption, ...parcel.options.filter((o) => o !== baselineOption)];

  const columns: ScenarioColumn[] = ordered.map((option) => {
    const a = r.assessments.find((x) => x.optionId === option.id)!;
    const isBaseline = option.id === baselineId;
    // Costs and impacts come from the engine's baseline comparison; the
    // baseline itself (and every option when there is none) has no comparison.
    const side = a.vsBaseline?.option ?? sideOf(option);
    const { kicker, tone } = kickerOf(a, isBaseline, r.suggestedOptionIds.includes(option.id), r.outcome);
    return {
      id: option.id,
      name: optionLabel(parcel.options, option.id),
      greenUse: greenUseLabel(option),
      kicker,
      tone,
      isBaseline,
      gate1Status: a.gate1.status,
      gate1: gate1Text(a),
      gate2: gate2Text(a),
      delta: deltaOf(a, isBaseline, baselineAssessment),
      capitalCost: formatMyr(side.capitalCostMyr),
      annualNetCost: formatAnnualNetCost(side.annualNetCostMyr),
      funding: FUNDING_LABELS[side.fundingStatus],
      risks: side.risks,
      nonMonetisedImpacts: side.nonMonetisedImpacts,
      emissions: compareEmissions(option, baselineOption),
      emissionSources: emissionsOf(option).map((e) => ({
        source: e.source,
        reason: e.reason,
        evidence: evidenceRefs(e.evidenceIds, parcel.evidence),
      })),
      resilienceBenefits: [...(option.resilienceBenefits ?? [])],
    };
  });

  const blockedNotes = columns.flatMap((c) => {
    const a = r.assessments.find((x) => x.optionId === c.id)!;
    return a.gate1.status === "eligible" ? [] : [blockedNote(c.name, a)];
  });

  return {
    parcelId: parcel.id,
    facts: assessment.facts,
    scoringVersion: r.scoringVersion,
    outcome: r.outcome,
    columns,
    baselineId,
    highlights: highlights(columns, r.assessments, baselineId, parcel),
    blockedNotes,
    watch: watchLists(assessment.summary),
  };
}

/**
 * Reads the hidden column IDs from the URL. Unknown IDs and the baseline are
 * dropped (the baseline is always shown), and if the list would hide every
 * column it is ignored, so one column always shows.
 */
export function parseHiddenColumns(value: string | null, columnIds: readonly string[], baselineId: string | null): Set<string> {
  if (!value) return new Set();
  const hidden = new Set(value.split(",").filter((id) => id !== baselineId && columnIds.includes(id)));
  return hidden.size >= columnIds.length ? new Set() : hidden;
}
