import { buildDefaultAction, mergeActions } from "./actions";
import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { DIMENSION_LABELS, PATHWAY_LABELS, recommendParcel, scoreBand } from "./decision-engine";
import { serialiseFilters, type FilterableParcel, type ParcelFilters, type ReviewFilter } from "./filters";
import { formatHectares, formatMyr } from "./format";
import { summariseRows, toPortfolioRow, type PortfolioRow, type PortfolioSummary } from "./portfolio";
import { summariseIdleByState, type IdleFigures, type IdleParcel } from "./states";
import type {
  ActionRow,
  Check,
  Gate1Status,
  LandOption,
  Outcome,
  Parcel,
  ParcelRecommendation,
  Utilisation,
} from "./types";

// Data for the Overview screen (tickets 14 and 29; ARCHITECTURE.md §10.2, §10.3).
//
// The server loads the parcels and runs the engine once per parcel. This module
// turns each result into a small, serialisable `OverviewParcel`, which the
// client filters and summarises as the URL filters change: the key figures,
// the "Next steps to review" and utilisation by area are all pure functions
// of the filtered rows. Every sentence here is built from the engine's result
// and the data's own reason strings: nothing is hard-coded per parcel.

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
  /** An estimated lot (ticket 36, D25), built from a learning figure's totals; it has no location. */
  estimated: boolean;
  /** The engine's review flags (required here, so the review filter always works). */
  flags: PortfolioRow["flags"];
  /** The parcel's outcome (required here, so the pathway filter always works). */
  outcome: PortfolioRow["outcome"];
  /**
   * The parcel's row in the action tracker (its saved row, or else its
   * default) has a next action recorded (ticket 29).
   */
  hasNextStep: boolean;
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
 * the engine once per parcel with `config`. `savedActions` are the action
 * tracker's saved rows: each parcel's tracker row is its saved row, or else its
 * default (`mergeActions`, as on the tracker), and `hasNextStep` says whether
 * it records a next action. Pure.
 */
export function buildOverviewParcels(
  parcels: readonly Parcel[],
  config: ScoringConfig = SCORING_CONFIG,
  savedActions: readonly ActionRow[] = [],
): OverviewParcel[] {
  const recommendations = parcels.map((parcel) => recommendParcel(parcel, config));
  const tracker = mergeActions(
    parcels.map((parcel, i) => buildDefaultAction(parcel, recommendations[i]!)),
    savedActions,
  );
  return parcels.map((parcel, index) => {
    const recommendation = recommendations[index]!;
    const row = toPortfolioRow(parcel, recommendation);
    return {
      number: index + 1,
      id: parcel.id,
      state: parcel.state,
      district: parcel.district,
      ministry: parcel.ministry,
      utilisation: parcel.utilisation,
      location: parcel.location ? { lat: parcel.location.lat, lng: parcel.location.lng } : null,
      estimated: parcel.estimateOf !== undefined,
      areaHa: row.areaHa,
      annualHoldingCostMyr: row.annualHoldingCostMyr,
      outcome: row.outcome,
      flags: [...row.flags],
      gate1Statuses: [...row.gate1Statuses],
      hasNextStep: (tracker[index]?.nextAction.trim() ?? "") !== "",
    };
  });
}

/** Sorted distinct values of a parcel field, for filter drop-downs. */
export function distinctValues(parcels: readonly FilterableParcel[], key: "state" | "ministry"): string[] {
  return [...new Set(parcels.map((p) => p[key]))].sort((a, b) => a.localeCompare(b, "en-GB"));
}

// ---------------------------------------------------------------------------
// Key figures (ticket 29)

/** The parcel fields the Overview's figures read. */
export type OverviewRow = PortfolioRow & IdleParcel & Pick<OverviewParcel, "hasNextStep">;

/** Every number behind the Overview's four key figures, for the parcels shown. */
export interface OverviewFigures {
  /** The portfolio summary, exactly as `summariseRows` (and so `summarisePortfolio`) gives it. */
  summary: PortfolioSummary;
  /** States and federal territories with at least one parcel shown. */
  stateCount: number;
  /** Idle and underutilised land, from `summariseIdleByState`. */
  idle: IdleFigures;
}

/** The figures behind the key-figure tiles. Pure. */
export function overviewFigures(rows: readonly OverviewRow[]): OverviewFigures {
  return {
    summary: summariseRows(rows),
    stateCount: new Set(rows.map((r) => r.state)).size,
    idle: summariseIdleByState(rows).total,
  };
}

/** Rounds away floating-point noise from summing decimal hectares (as `summariseRows` does). */
const roundArea = (value: number) => Math.round(value * 1e6) / 1e6;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One key-figure tile's text. */
export interface KeyFigure {
  id: "parcels" | "idle" | "suggested" | "cost";
  label: string;
  /** The shorter label used below 640 px (artboard 2). */
  shortLabel: string;
  value: string;
  /** Smaller text after the value, such as "of 40". */
  valueSuffix?: string;
  note: string;
  /** The shorter note used below 640 px. */
  shortNote: string;
}

/** The text of the four key-figure tiles (artboards 1 and 2). Pure. */
export function keyFigures(figures: OverviewFigures): KeyFigure[] {
  const { summary, stateCount, idle } = figures;
  const { parcelCount, annualHoldingCost: cost } = summary;
  const further = summary.pathwayBreakdown.further_review;
  return [
    {
      id: "parcels",
      label: "Federal parcels",
      shortLabel: "Parcels",
      value: String(parcelCount),
      note: `${formatHectares(summary.totalAreaHa)} in ${plural(stateCount, "state or territory", "states and territories")}`,
      shortNote: formatHectares(summary.totalAreaHa),
    },
    {
      id: "idle",
      label: "Idle or underutilised",
      shortLabel: "Idle or underutilised",
      value: formatHectares(idle.combined.ha),
      note: `${plural(idle.combined.parcels, "parcel")} · idle ${formatHectares(idle.idle.ha)} · underutilised ${formatHectares(idle.underutilised.ha)}`,
      shortNote: plural(idle.combined.parcels, "parcel"),
    },
    {
      id: "suggested",
      label: "Option suggested for review",
      shortLabel: "Suggested for review",
      value: String(summary.readinessCount),
      valueSuffix: `of ${parcelCount}`,
      note: `${plural(further, "parcel needs", "parcels need")} further review`,
      shortNote: `${further} need${further === 1 ? "s" : ""} further review`,
    },
    {
      id: "cost",
      label: "Annual holding cost",
      shortLabel: "Holding cost / yr",
      value: formatMyr(cost.totalMyr),
      note: `Indicative · across ${cost.knownCount} of ${plural(parcelCount, "parcel")}; ${cost.missingCount} not recorded`,
      shortNote: `${cost.knownCount} of ${parcelCount}; ${cost.missingCount} not recorded`,
    },
  ];
}

// ---------------------------------------------------------------------------
// Next steps to review (ticket 29; the four prompts approved on the canvas)

/** Parcels with no option eligible at Gate 1 (the engine's `no_eligible_options` flag). Pure. */
export function countNoEligibleOption(rows: readonly Pick<PortfolioRow, "flags">[]): number {
  return rows.filter((r) => r.flags.includes("no_eligible_options")).length;
}

/** Parcels whose eligible options cannot be compared for missing ratings (`missing_evidence`). Pure. */
export function countMissingEvidence(rows: readonly Pick<PortfolioRow, "flags">[]): number {
  return rows.filter((r) => r.flags.includes("missing_evidence")).length;
}

/** The states holding the most idle plus underutilised land, and their combined hectares. */
export interface TopIdleStates {
  /** Largest first; ties keep the fixed order of `geography.ts`. Only states with some such land. */
  states: string[];
  /** Their idle plus underutilised hectares, together. */
  ha: number;
}

/**
 * The `count` states (two by default) holding the most idle plus
 * underutilised hectares, from `summariseIdleByState`. Fewer when fewer
 * states have any. Pure.
 */
export function topIdleStates(rows: readonly IdleParcel[], count = 2): TopIdleStates {
  const ranked = summariseIdleByState(rows)
    .rows.filter((r) => r.combined.ha > 0)
    .map((r, order) => ({ r, order }))
    .sort((a, b) => b.r.combined.ha - a.r.combined.ha || a.order - b.order)
    .slice(0, count)
    .map(({ r }) => r);
  return { states: ranked.map((r) => r.state), ha: roundArea(ranked.reduce((sum, r) => sum + r.combined.ha, 0)) };
}

/** Parcels shown whose action tracker row has a next step to review. Pure. */
export function countOpenNextSteps(rows: readonly Pick<OverviewParcel, "hasNextStep">[]): number {
  return rows.filter((r) => r.hasNextStep).length;
}

/** One "Next steps to review" prompt. */
export interface NextStep {
  id: ReviewFilter | "top_states" | "action_tracker";
  /** The figure, for example "7" or "48.6 ha". */
  value: string;
  /** The sentence after the figure (artboard 1). */
  text: string;
  /** The shorter sentence used below 640 px (artboard 2). */
  shortText: string;
  /** Where the prompt leads, or null when there is nothing to show. */
  href: string | null;
  linkText: string;
}

function joinAnd(items: readonly string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The land register filtered as the page is, narrowed to one review flag. */
export function reviewHref(filters: ParcelFilters, review: ReviewFilter): string {
  return `/land?${serialiseFilters({ ...filters, review })}`;
}

/**
 * The four prompts, for the parcels shown with these filters. The two Gate 1
 * and evidence prompts link to the land register with the same filters plus a
 * review filter, so it lists exactly the parcels counted (the register takes
 * one review filter, so while the page is already filtered by the other one
 * that prompt has no link); the states prompt
 * links to the summary by state (keeping the ministry, the one filter it
 * reads); the last links to the action tracker. Pure.
 */
export function nextSteps(rows: readonly (OverviewRow & Pick<PortfolioRow, "flags">)[], filters: ParcelFilters): NextStep[] {
  const noEligible = countNoEligibleOption(rows);
  const missing = countMissingEvidence(rows);
  const top = topIdleStates(rows);
  const open = countOpenNextSteps(rows);
  const parcels = (n: number) => (n === 1 ? "parcel has" : "parcels have");
  const linkable = (review: ReviewFilter, n: number) =>
    n > 0 && (filters.review === null || filters.review === review) ? reviewHref(filters, review) : null;
  const parcelIs = (n: number) => (n === 1 ? "parcel is" : "parcels are");

  let stateText: string;
  let stateShort: string;
  if (top.states.length === 0) {
    stateText = "No idle or underutilised land among the parcels shown";
    stateShort = "No idle or underutilised land";
  } else if (top.states.length === 1) {
    stateText = `idle or underutilised in ${top.states[0]}, the only state with any`;
    stateShort = `idle or underutilised in ${top.states[0]}`;
  } else {
    stateText = `idle or underutilised in ${joinAnd(top.states)}, the ${top.states.length === 2 ? "two" : String(top.states.length)} largest`;
    stateShort = `idle or underutilised in ${joinAnd(top.states)}`;
  }

  return [
    {
      id: "no_eligible_options",
      value: String(noEligible),
      text: `${parcels(noEligible)} no option eligible at Gate 1 yet`,
      shortText: "No option eligible at Gate 1",
      href: linkable("no_eligible_options", noEligible),
      linkText: "Check their Gate 1 issues",
    },
    {
      id: "missing_evidence",
      value: String(missing),
      text: `${parcelIs(missing)} missing evidence`,
      shortText: "Missing evidence",
      href: linkable("missing_evidence", missing),
      linkText: "See what is missing",
    },
    {
      id: "top_states",
      value: formatHectares(top.ha),
      text: stateText,
      shortText: stateShort,
      href: top.states.length > 0 ? (filters.ministry ? `/states?ministry=${encodeURIComponent(filters.ministry)}` : "/states") : null,
      linkText: "Compare states",
    },
    {
      id: "action_tracker",
      value: String(open),
      text: `${open === 1 ? "parcel has a next step" : "parcels each have a next step"} to review in the action tracker`,
      shortText: `next ${open === 1 ? "step" : "steps"} in the action tracker`,
      href: open > 0 ? "/actions" : null,
      linkText: "Open the action tracker",
    },
  ];
}

// ---------------------------------------------------------------------------
// Utilisation by area (ticket 29)

/** One row of "Utilisation by area". */
export interface UtilisationArea {
  utilisation: Utilisation;
  parcels: number;
  ha: number;
  /** Share of the total area shown, as a percentage (0–100), unrounded. */
  share: number;
}

/** Parcels and hectares by observed utilisation, in `UTILISATION_LABELS` order, with each one's share of the area. Pure. */
export function utilisationByArea(rows: readonly Pick<Parcel, "utilisation" | "areaHa">[]): {
  rows: UtilisationArea[];
  totalHa: number;
} {
  const totalHa = roundArea(rows.reduce((sum, r) => sum + r.areaHa, 0));
  const result = (Object.keys(UTILISATION_LABELS) as Utilisation[]).map((utilisation) => {
    const matching = rows.filter((r) => r.utilisation === utilisation);
    const ha = roundArea(matching.reduce((sum, r) => sum + r.areaHa, 0));
    return { utilisation, parcels: matching.length, ha, share: totalHa === 0 ? 0 : (ha / totalHa) * 100 };
  });
  return { rows: result, totalHa };
}
