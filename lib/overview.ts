import { buildDefaultAction } from "./actions";
import { STATES } from "./config/geography";
import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { DIMENSION_LABELS, PATHWAY_LABELS, recommendParcel, scoreBand } from "./decision-engine";
import { EMPTY_FILTERS, serialiseFilters, type FilterableParcel, type ParcelFilters, type ReviewFilter } from "./filters";
import { formatHectares, formatHectaresNumber, formatMyr, formatPercent } from "./format";
import { OUTCOMES, toPortfolioRow, type PortfolioRow, type PortfolioSummary } from "./portfolio";
import { summariseIdleByState } from "./states";
import {
  UTILISATIONS,
  type ActionRow,
  type Check,
  type Gate1Status,
  type LandOption,
  type Outcome,
  type Parcel,
  type ParcelRecommendation,
  type ReviewFlag,
  type Utilisation,
} from "./types";

// Data for the Overview screen (tickets 14 and 29; ARCHITECTURE.md §10.2, §10.3).
//
// The server loads the parcels and the saved action rows and runs the engine
// once per parcel. This module turns each result into a small, serialisable
// `OverviewParcel`, which the client filters and summarises (`summariseRows`)
// as the URL filters change. Every figure and sentence on the page is built
// here from that summary, the engine's result and the data's own reason
// strings: nothing is hard-coded per parcel.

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
  /** The engine's review flags; always present, so the `review` filter can read them. */
  flags: readonly ReviewFlag[];
  /** True when the action tracker holds a next step for this parcel (saved, or its default). */
  hasOpenNextStep: boolean;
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
 * True when an action row is an open next step. Every approval status is
 * still open (there is deliberately no "approved" or "done" status, D7), so a
 * row is open whenever it names a next action.
 */
export function isOpenNextStep(row: Pick<ActionRow, "nextAction">): boolean {
  return row.nextAction.trim() !== "";
}

/**
 * The Overview's per-parcel data, in the order given, numbered from 1. Runs
 * the engine once per parcel with `config`. `savedActions` are the action
 * tracker's saved rows; a parcel without one has its default row, exactly as
 * the tracker shows it (`mergeActions`). Pure.
 */
export function buildOverviewParcels(
  parcels: readonly Parcel[],
  config: ScoringConfig = SCORING_CONFIG,
  savedActions: readonly ActionRow[] = [],
): OverviewParcel[] {
  const saved = new Map(savedActions.map((row) => [row.parcelId, row]));
  return parcels.map((parcel, index) => {
    const recommendation = recommendParcel(parcel, config);
    const row = toPortfolioRow(parcel, recommendation);
    const action = saved.get(parcel.id) ?? buildDefaultAction(parcel, recommendation);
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
      hasOpenNextStep: isOpenNextStep(action),
    };
  });
}

/** Sorted distinct values of a parcel field, for filter drop-downs. */
export function distinctValues(parcels: readonly FilterableParcel[], key: "state" | "ministry"): string[] {
  return [...new Set(parcels.map((p) => p[key]))].sort((a, b) => a.localeCompare(b, "en-GB"));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The page's intro line, from every parcel in the data (not the filtered
 * ones): "40 synthetic federal parcels across all 13 states and 3 federal
 * territories." Pure.
 */
export function overviewIntro(parcels: readonly Pick<FilterableParcel, "state">[]): string {
  const present = new Set(parcels.map((p) => p.state));
  const states = STATES.filter((s) => s.kind === "state");
  const territories = STATES.filter((s) => s.kind === "federal_territory");
  const where =
    states.every((s) => present.has(s.name)) && territories.every((t) => present.has(t.name))
      ? `across all ${states.length} states and ${territories.length} federal territories`
      : `across ${plural(present.size, "state or territory", "states and territories")}`;
  return `${plural(parcels.length, "synthetic federal parcel")} ${where}.`;
}

/** One key figure. `parts` splits the idle and underutilised tile's bar. */
export interface KeyFigure {
  label: string;
  value: string;
  /** A smaller second part of the value, such as "of 40". */
  valueSuffix?: string;
  note: string;
  /** Idle and underutilised shares of the total area, as percentages, for the tile's bar. */
  bar?: { idlePct: number; underutilisedPct: number };
}

/** Hectares as a share of a total, as a percentage; 0 when the total is 0. */
function sharePct(ha: number, total: number): number {
  return total === 0 ? 0 : (ha / total) * 100;
}

/**
 * The four key figures (ticket 29), from the summary of the parcels shown.
 * Every value comes from `summary`; nothing is hard-coded. Pure.
 */
export function keyFigures(summary: PortfolioSummary): KeyFigure[] {
  const { parcelCount, annualHoldingCost: cost, byUtilisation } = summary;
  const idle = byUtilisation.idle;
  const under = byUtilisation.underutilised;
  const further = summary.pathwayBreakdown.further_review;
  return [
    {
      label: "Federal parcels",
      value: String(parcelCount),
      note: `${formatHectares(summary.totalAreaHa)} in ${plural(summary.stateCount, "state or territory", "states and territories")}`,
    },
    {
      label: "Idle or underutilised",
      value: formatHectares(idle.ha + under.ha),
      note: `${plural(idle.parcels + under.parcels, "parcel")} · idle ${formatHectaresNumber(idle.ha)} · underutilised ${formatHectaresNumber(under.ha)}`,
      bar: {
        idlePct: sharePct(idle.ha, summary.totalAreaHa),
        underutilisedPct: sharePct(under.ha, summary.totalAreaHa),
      },
    },
    {
      label: "Option suggested for review",
      value: String(summary.readinessCount),
      valueSuffix: `of ${parcelCount}`,
      note: `${plural(further, "parcel needs", "parcels need")} further review`,
    },
    {
      label: "Annual holding cost",
      value: formatMyr(cost.totalMyr),
      note: `Indicative · across ${cost.knownCount} of ${plural(parcelCount, "parcel")}; ${cost.missingCount} not recorded`,
    },
  ];
}

/** One "Next steps to review" prompt. */
export interface NextStep {
  key: "no_eligible_options" | "missing_evidence" | "top_states" | "open_actions";
  value: string;
  text: string;
  href: string;
  linkText: string;
}

/** The land register with the page's filters plus a review filter. */
function registerWithReview(filters: ParcelFilters, review: ReviewFilter): string {
  return `/land?${serialiseFilters({ ...filters, review })}`;
}

/** Parcels in `rows` that the engine gives `flag`. */
export function countWithFlag(rows: readonly Pick<OverviewParcel, "flags">[], flag: ReviewFlag): number {
  return rows.filter((r) => r.flags.includes(flag)).length;
}

/**
 * The (at most) two states holding the most idle plus underutilised hectares
 * among these parcels, largest first; ties keep the fixed order of
 * `geography.ts`. States with none are left out.
 */
export function topIdleStates(
  rows: readonly Pick<OverviewParcel, "state" | "areaHa" | "utilisation">[],
): { states: string[]; ha: number } {
  const top = summariseIdleByState(rows)
    .rows.filter((r) => r.combined.ha > 0)
    .sort((a, b) => b.combined.ha - a.combined.ha)
    .slice(0, 2);
  return { states: top.map((r) => r.state), ha: Math.round(top.reduce((sum, r) => sum + r.combined.ha, 0) * 100) / 100 };
}

/**
 * The four "Next steps to review" prompts approved on the canvas (ticket 29),
 * each counted over the parcels shown and linking to a view that lists what
 * it counts. `filters` are the page's filters, carried into each link. Pure.
 */
export function nextSteps(rows: readonly OverviewParcel[], filters: ParcelFilters): NextStep[] {
  const noEligible = countWithFlag(rows, "no_eligible_options");
  const missing = countWithFlag(rows, "missing_evidence");
  const top = topIdleStates(rows);
  const open = rows.filter((r) => r.hasOpenNextStep).length;
  const statesQuery = serialiseFilters({ ...EMPTY_FILTERS, ministry: filters.ministry });

  let topText: string;
  if (top.states.length === 2) topText = `idle or underutilised in ${top.states[0]} and ${top.states[1]}, the two largest`;
  else if (top.states.length === 1) topText = `idle or underutilised, all in ${top.states[0]}`;
  else topText = "idle or underutilised in the parcels shown";

  return [
    {
      key: "no_eligible_options",
      value: String(noEligible),
      text: `${noEligible === 1 ? "parcel has" : "parcels have"} no option eligible at Gate 1 yet`,
      href: registerWithReview(filters, "no_eligible_options"),
      linkText: "Check their Gate 1 issues",
    },
    {
      key: "missing_evidence",
      value: String(missing),
      text: `${missing === 1 ? "parcel is" : "parcels are"} missing evidence`,
      href: registerWithReview(filters, "missing_evidence"),
      linkText: "See what is missing",
    },
    {
      key: "top_states",
      value: formatHectares(top.ha),
      text: topText,
      href: statesQuery ? `/states?${statesQuery}` : "/states",
      linkText: "Compare states",
    },
    {
      key: "open_actions",
      value: String(open),
      text: `${open === 1 ? "parcel has" : "parcels each have"} a next step to review in the action tracker`,
      href: "/actions",
      linkText: "Open the action tracker",
    },
  ];
}

/** One bar of the suggested-pathway chart. */
export interface PathwayBar {
  outcome: Outcome;
  label: string;
  count: number;
  /** Bar length as a percentage of the longest bar. */
  pct: number;
}

/** The suggested-pathway bars, in `OUTCOMES` order, scaled to the largest count. Pure. */
export function pathwayBars(summary: PortfolioSummary): PathwayBar[] {
  const max = Math.max(0, ...OUTCOMES.map((o) => summary.pathwayBreakdown[o]));
  return OUTCOMES.map((outcome) => {
    const count = summary.pathwayBreakdown[outcome];
    return { outcome, label: OUTCOME_LABELS[outcome], count, pct: max === 0 ? 0 : (count / max) * 100 };
  });
}

/** One row of the "Utilisation by area" table. */
export interface UtilisationRow {
  utilisation: Utilisation;
  label: string;
  parcels: number;
  ha: number;
  /** Share of the total area, as a percentage (0 when the total is 0). */
  pct: number;
  /** `pct` as shown, for example "12%". */
  share: string;
}

/** Parcels, hectares and share of the area for each utilisation, in display order. Pure. */
export function utilisationRows(summary: PortfolioSummary): UtilisationRow[] {
  return UTILISATIONS.map((utilisation) => {
    const { parcels, ha } = summary.byUtilisation[utilisation];
    const pct = sharePct(ha, summary.totalAreaHa);
    return { utilisation, label: UTILISATION_LABELS[utilisation], parcels, ha, pct, share: formatPercent(pct) };
  });
}
