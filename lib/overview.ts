import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { DIMENSION_LABELS, PATHWAY_LABELS, recommendParcel, scoreBand } from "./decision-engine";
import type { FilterableParcel } from "./filters";
import { formatHectares, formatMyr } from "./format";
import { toPortfolioRow, type PortfolioRow, type PortfolioSummary } from "./portfolio";
import type { Check, Gate1Status, LandOption, Outcome, Parcel, ParcelRecommendation, Utilisation } from "./types";

// Data for the Overview screen (ticket 14; ARCHITECTURE.md §10.2, §10.3).
//
// The server loads the parcels and runs the engine once per parcel. This module
// turns each result into a small, serialisable `OverviewParcel`, which the
// client filters and summarises (`summariseRows`) as the URL filters change.
// Every sentence here is built from the engine's result and the data's own
// reason strings: nothing is hard-coded per parcel.

/** Display names for observed utilisation. */
export const UTILISATION_LABELS: Readonly<Record<Utilisation, string>> = {
  idle: "Idle",
  underutilised: "Underutilised",
  utilised: "Utilised",
  unknown: "Unknown",
};

/** Display names for parcel outcomes, including further review. */
export const OUTCOME_LABELS: Readonly<Record<Outcome, string>> = {
  ...PATHWAY_LABELS,
  further_review: "Further review",
};

/**
 * The kinds of risk flag listed on the Overview, in display order: Gate 1
 * problems first, then the engine's review flags.
 */
export const RISK_KINDS = [
  "restricted",
  "verification_required",
  "no_eligible_options",
  "missing_evidence",
  "tie",
  "low_score",
  "material_trade_off",
  "no_baseline",
] as const;
export type RiskKind = (typeof RISK_KINDS)[number];

export const RISK_KIND_LABELS: Readonly<Record<RiskKind, string>> = {
  restricted: "Blocked at Gate 1",
  verification_required: "Verification required",
  no_eligible_options: "No eligible options",
  missing_evidence: "Missing evidence",
  tie: "Tied scores",
  low_score: "Low score",
  material_trade_off: "Material trade-off",
  no_baseline: "No baseline",
};

/** One risk flag for one parcel. */
export interface RiskItem {
  parcelId: string;
  kind: RiskKind;
  /** Built from the engine's result and the data's reason strings. */
  text: string;
}

/** Everything the Overview's client components need about one parcel. */
export interface OverviewParcel extends FilterableParcel, PortfolioRow {
  /** 1-based position in the full parcel list; the marker number on the map. */
  number: number;
  location: Parcel["location"];
  risks: RiskItem[];
}

function joinWithAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Pathway label, with the option ID added when two options share a pathway. */
export function optionLabel(options: readonly LandOption[], optionId: string): string {
  const option = options.find((o) => o.id === optionId);
  if (!option) return optionId;
  const shared = options.filter((o) => o.pathway === option.pathway).length > 1;
  return shared ? `${PATHWAY_LABELS[option.pathway]} (${option.id})` : PATHWAY_LABELS[option.pathway];
}

function optionsPhrase(labels: readonly string[]): string {
  return `${joinWithAnd(labels)} ${labels.length === 1 ? "option" : "options"}`;
}

/**
 * One sentence per distinct blocking check for options with this Gate 1
 * status. Options blocked by the same check and reason share a sentence.
 */
function gate1Text(
  options: readonly LandOption[],
  recommendation: ParcelRecommendation,
  status: Exclude<Gate1Status, "eligible">,
): string {
  const groups = new Map<string, { check: Check; optionIds: string[] }>();
  const unexplained: string[] = [];
  for (const a of recommendation.assessments) {
    if (a.gate1.status !== status) continue;
    if (a.gate1.blocking.length === 0) unexplained.push(a.optionId);
    for (const check of a.gate1.blocking) {
      const key = JSON.stringify([check.criterion, check.status, check.reason]);
      const group = groups.get(key) ?? { check, optionIds: [] };
      group.optionIds.push(a.optionId);
      groups.set(key, group);
    }
  }
  const sentences = [...groups.values()].map(({ check, optionIds }) => {
    const labels = optionIds.map((id) => optionLabel(options, id));
    return `${optionsPhrase(labels)}: ${check.criterion} ${check.status} — ${check.reason}`;
  });
  if (unexplained.length > 0) {
    sentences.push(`${optionsPhrase(unexplained.map((id) => optionLabel(options, id)))}: no Gate 1 checks recorded.`);
  }
  return sentences.join(" ");
}

function topScoreOf(recommendation: ParcelRecommendation): number | null {
  const scores = recommendation.assessments.flatMap((a) =>
    a.gate1.status === "eligible" && a.gate2.status === "complete" ? [a.gate2.score] : [],
  );
  return scores.length === 0 ? null : Math.max(...scores);
}

/**
 * The risk flags for one parcel, in `RISK_KINDS` order. A parcel with no
 * eligible option already has a Gate 1 row explaining why, so the
 * `no_eligible_options` row is only added when there is no Gate 1 row (for
 * example, a parcel with no options at all).
 */
export function riskItems(
  parcel: Parcel,
  recommendation: ParcelRecommendation,
  config: ScoringConfig = SCORING_CONFIG,
): RiskItem[] {
  const options = parcel.options;
  const statuses = new Set(recommendation.assessments.map((a) => a.gate1.status));
  const flags = new Set(recommendation.flags);
  const items: RiskItem[] = [];
  const add = (kind: RiskKind, text: string) => items.push({ parcelId: parcel.id, kind, text });

  if (statuses.has("restricted")) add("restricted", gate1Text(options, recommendation, "restricted"));
  if (statuses.has("verification_required")) {
    add("verification_required", gate1Text(options, recommendation, "verification_required"));
  }
  if (flags.has("no_eligible_options") && items.length === 0) {
    add("no_eligible_options", options.length === 0 ? "No options recorded." : "No option passed Gate 1.");
  }
  if (flags.has("missing_evidence")) {
    const byOption = new Map<string, string[]>();
    for (const m of recommendation.missingEvidence) {
      byOption.set(m.optionId, [...(byOption.get(m.optionId) ?? []), DIMENSION_LABELS[m.dimension]]);
    }
    const sentences = [...byOption].map(
      ([optionId, dims]) => `${optionsPhrase([optionLabel(options, optionId)])} has no rating for ${joinWithAnd(dims).toLowerCase()}.`,
    );
    add("missing_evidence", `${sentences.join(" ")} Eligible options cannot be compared until missing ratings are recorded.`);
  }
  const top = topScoreOf(recommendation);
  if (flags.has("tie")) {
    const labels = recommendation.suggestedOptionIds.map((id) => optionLabel(options, id));
    const quantifier = labels.length > 2 ? "all" : "both";
    add("tie", `${joinWithAnd(labels)} ${quantifier} score ${top}; the engine does not choose between tied options.`);
  }
  if (flags.has("low_score") && top !== null) {
    add("low_score", `Best eligible option scores ${top}, in the ${scoreBand(top, config)} band.`);
  }
  if (flags.has("material_trade_off")) {
    const lines = recommendation.rationale.filter((line) => line.startsWith("Material trade-off: "));
    add("material_trade_off", lines.map((line) => line.slice("Material trade-off: ".length)).join(" "));
  }
  if (flags.has("no_baseline")) add("no_baseline", "No retain option to compare against.");
  return items;
}

/**
 * The Overview's per-parcel data, in the order given, numbered from 1. Runs
 * the engine once per parcel with `config`. Pure.
 */
export function buildOverviewParcels(
  parcels: readonly Parcel[],
  config: ScoringConfig = SCORING_CONFIG,
): OverviewParcel[] {
  return parcels.map((parcel, index) => {
    const recommendation = recommendParcel(parcel, config);
    const row = toPortfolioRow(parcel, recommendation);
    return {
      number: index + 1,
      id: parcel.id,
      state: parcel.state,
      district: parcel.district,
      ministry: parcel.ministry,
      utilisation: parcel.utilisation,
      location: parcel.location ? { lat: parcel.location.lat, lng: parcel.location.lng } : null,
      areaHa: row.areaHa,
      annualHoldingCostMyr: row.annualHoldingCostMyr,
      outcome: row.outcome,
      flags: [...row.flags],
      gate1Statuses: [...row.gate1Statuses],
      risks: riskItems(parcel, recommendation, config),
    };
  });
}

/** The risk flags of these parcels, by kind (`RISK_KINDS` order), then parcel order. */
export function sortRisks(parcels: readonly OverviewParcel[]): RiskItem[] {
  const all = parcels.flatMap((p) => p.risks);
  return RISK_KINDS.flatMap((kind) => all.filter((item) => item.kind === kind));
}

/** Sorted distinct values of a parcel field, for filter drop-downs. */
export function distinctValues(parcels: readonly FilterableParcel[], key: "state" | "ministry"): string[] {
  return [...new Set(parcels.map((p) => p[key]))].sort((a, b) => a.localeCompare(b, "en-GB"));
}

/** The text of each key-figure tile, from the summary of the parcels shown. Pure. */
export function metricTiles(
  summary: PortfolioSummary,
  totalParcels: number,
): { label: string; value: string; note: string }[] {
  const { parcelCount, annualHoldingCost: cost, riskFlags } = summary;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return [
    {
      label: "Synthetic parcels",
      value: String(parcelCount),
      note: parcelCount === totalParcels ? `All ${totalParcels} in the data` : `Filtered from ${totalParcels}`,
    },
    { label: "Total area", value: formatHectares(summary.totalAreaHa), note: `Sum of ${plural(parcelCount, "parcel")}` },
    {
      label: "Annual holding cost",
      value: formatMyr(cost.totalMyr),
      note: `Across ${cost.knownCount} of ${plural(parcelCount, "parcel")}; ${cost.missingCount} not recorded`,
    },
    { label: "Ready for review", value: String(summary.readinessCount), note: "Single eligible top option" },
    {
      label: "Further review",
      value: String(summary.pathwayBreakdown.further_review),
      note: "Blocked, missing, tied or low",
    },
    {
      label: "Gate 1 issues",
      value: String(riskFlags.gate1IssueParcels),
      note: `${riskFlags.restrictedParcels} restricted · ${riskFlags.verificationRequiredParcels} need verification`,
    },
  ];
}
