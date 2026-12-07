import { KL_IDLE_FIGURE, figureTotals } from "./config/kl-idle-figure";
import { PTP_IDLE_FIGURE, ptpFigureRows, ptpFigureTotals } from "./config/ptp-idle-figure";
import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { formatDate, formatHectares, formatPercent } from "./format";
import { OUTCOME_LABELS, UTILISATION_LABELS } from "./overview";
import { DIMENSIONS, type Dimension, type Outcome, type Utilisation } from "./types";

// Content for the Method & limits screen (ticket 19; ARCHITECTURE.md §8.1,
// §10.1, §16).
//
// /method does not read the database. Every number on the page (weights,
// bands, rating scale, trade-off rule, version and status) comes from the
// scoring configuration passed in, so the documentation cannot drift from the
// code: change SCORING_CONFIG and the page changes with no other edit. The
// rest is fixed explanatory text. Taxonomy descriptions are keyed by the
// domain types, so adding a utilisation or pathway without describing it here
// is a type error.

export interface Term {
  term: string;
  description: string;
}

export interface WeightRow {
  dimension: Dimension;
  label: string;
  /** The weight as a share of the 100 points, e.g. "25%". */
  weight: string;
}

export interface BandRow {
  band: "high" | "moderate" | "low";
  label: string;
  range: string;
}

export interface Gate {
  name: string;
  question: string;
  description: string;
}

export interface Lesson {
  lesson: string;
  whereItAppears: string;
}

export interface MethodView {
  version: string;
  status: string;
  utilisation: Term[];
  pathways: Term[];
  gates: Gate[];
  weights: WeightRow[];
  formula: string;
  bands: BandRow[];
  rules: string[];
  dataSources: string[];
  limitations: string[];
  lessons: Lesson[];
  sdgNote: string;
}

/** Full names for the Gate 2 dimensions, as on the Method artboard. */
export const DIMENSION_LONG_LABELS: Readonly<Record<Dimension, string>> = {
  publicNeed: "Public service need and strategic alignment",
  fiscalValue: "Fiscal value and affordability (incl. holding cost)",
  readiness: "Development feasibility and funding readiness",
  sustainability: "Environmental sustainability and climate resilience",
  socialBenefit: "Social benefit and inclusion",
};

const UTILISATION_DESCRIPTIONS: Readonly<Record<Utilisation, string>> = {
  idle: "no active use",
  underutilised: "partial or low-intensity use",
  utilised: "in active public use",
  unknown: "not yet validated",
};

const OUTCOME_DESCRIPTIONS: Readonly<Record<Outcome, string>> = {
  retain: "keep for current or strategic use",
  repurpose: "change to a different public use",
  lease_shared: "share or lease while keeping ownership",
  consider_disposal: "examine release of the land",
  further_review: "blocked, unresolved, tied or low-scoring",
};

const gates = (ratingMax: number): Gate[] => [
  {
    name: "Gate 1",
    question: "Is it permissible?",
    description:
      "Ownership, title conditions, statutory powers, planning, environment, rights and encroachment. Pass, fail, unknown or not applicable, each with evidence. Any fail restricts; any unknown requires verification. An option with no checks recorded requires verification. No score can override Gate 1.",
  },
  {
    name: "Gate 2",
    question: "Is it worthwhile and deliverable?",
    description:
      `Eligible options only. Five weighted dimensions rated 0–${ratingMax}. Any unknown rating means no total is calculated. Compared with retain as the baseline.`,
  },
  {
    name: "Gate 3",
    question: "Who can authorise it?",
    description:
      "Lead and consulted agencies, required approvals, next action and review date. Advisory only; real authorisation happens outside the prototype.",
  },
];

/** The estimated lots' line (ticket 36, D25). */
const ESTIMATED_LOTS_LINE =
  "The estimated lots are the idle lots behind the two figures below, one parcel per lot, for learning only. Each " +
  "area is an equal share of a figure's total for its ministry or state; district, title, costs and location are " +
  "not recorded, and every check is unknown, so each lot is suggested for further review.";

const DATA_SOURCES: readonly string[] = [
  "The demonstration parcels, their valuations and coordinates are synthetic, and are held in a demonstration database.",
  ESTIMATED_LOTS_LINE,
  "Every check and rating links to an evidence record with source and date.",
  "Missing facts show as “not recorded”, never as zero.",
  "Possible future official sources: JKPTG and JUPEM land records, satellite land-use layers, JPPH valuation benchmarks. Access is not assumed.",
  "The 3,483.05 ha figure from a 2025 parliamentary reply is context only and is not shown as a statistic.",
  klFigureSourceLine(),
  ptpFigureSourceLine(),
];

/** The Kuala Lumpur idle-land figure's line (ticket 33, D24), built from the figure so it follows it. */
function klFigureSourceLine(): string {
  const { lots, ha } = figureTotals(KL_IDLE_FIGURE);
  const { publisher, title, asOf } = KL_IDLE_FIGURE.source;
  return (
    `One figure for learning only: ${lots} idle federal lots (${formatHectares(ha, 2)}) in ` +
    `${KL_IDLE_FIGURE.state}, by ministry, from ${publisher}, “${title}” (${asOf === null ? "undated" : formatDate(asOf)}). ` +
    "Totals only, with no lot numbers or locations, and not for official use. Its lots are listed in the register as " +
    "estimated lots (ticket 36)."
  );
}

/** The PTP idle-land figure's line (ticket 34, D24), built from the figure so it follows it. */
function ptpFigureSourceLine(): string {
  const { lots, ha } = ptpFigureTotals(PTP_IDLE_FIGURE);
  const states = ptpFigureRows(PTP_IDLE_FIGURE).length;
  const { system, title, asOf } = PTP_IDLE_FIGURE.source;
  return (
    `A second figure for learning only: ${lots} idle federal lots (${formatHectares(ha, 2)}) held by ` +
    `${PTP_IDLE_FIGURE.holder} in ${states} states and federal territories, by state, from ${system}, “${title}” ` +
    `(status as at ${formatDate(asOf)}). A lot counts as idle when the list notes no federal development plan for it; ` +
    "rented lots are left out. Totals by state only, and not for official use. Its lots are listed in the register " +
    "as estimated lots, apart from the Kuala Lumpur figure's, which are different lots."
  );
}

const LIMITATIONS: readonly string[] = [
  "Coded rules represent a proposed process; they are not legal authority.",
  "Roles shown are indicative, not a delegation of legal powers.",
  "Action tracker edits are shared with everyone signed in and show who last changed each row; they are not audited, and the change log is not an official record.",
  "No real cadastre, boundaries, AI, sign-in or real authorisations.",
  "Jurisdiction and approvals must be confirmed for each real case.",
];

const LESSONS: readonly Lesson[] = [
  { lesson: "Common objectives and coordinated mandates (Mumford)", whereItAppears: "Shared gates and named agency responsibilities" },
  { lesson: "Public value and opportunity cost (Leung)", whereItAppears: "Retain baseline; fiscal and non-financial trade-offs" },
  { lesson: "Adaptive pathways under uncertainty (Lawrence)", whereItAppears: "Risk flags, review triggers, flexibility before irreversible steps" },
  { lesson: "Accountable digital delivery (John, O’Doherty)", whereItAppears: "Bounded suggestions, human review, no automatic approvals" },
  { lesson: "Foresight and scenarios (Jackson)", whereItAppears: "Scenario comparison and future uncertainties" },
  { lesson: "Traceability (Barraclough, Syncopate)", whereItAppears: "Evidence on every check; coded rules kept apart from legal authority" },
];

const SDG_NOTE = "Intended SDG contributions: 11, 12, 13, 16 and 17. These are aims, not demonstrated impact.";

const terms = <K extends string>(labels: Readonly<Record<K, string>>, descriptions: Readonly<Record<K, string>>): Term[] =>
  (Object.keys(descriptions) as K[]).map((k) => ({ term: labels[k], description: descriptions[k] }));

/** Everything the Method page shows, built from the given scoring configuration. */
export function buildMethodView(config: ScoringConfig = SCORING_CONFIG): MethodView {
  const { high, moderate } = config.bands;
  const { topMax, baselineMin } = config.materialTradeOff;
  return {
    version: config.version,
    status: config.status,
    utilisation: terms(UTILISATION_LABELS, UTILISATION_DESCRIPTIONS),
    pathways: terms(OUTCOME_LABELS, OUTCOME_DESCRIPTIONS),
    gates: gates(config.ratingMax),
    weights: DIMENSIONS.map((d) => ({
      dimension: d,
      label: DIMENSION_LONG_LABELS[d],
      weight: formatPercent(config.weights[d]),
    })),
    formula: `Score = sum of weight × rating ÷ ${config.ratingMax}, out of 100. Climate is rated as resilience (higher is better), not hazard severity.`,
    bands: [
      { band: "high", label: "High", range: `${high} to 100` },
      { band: "moderate", label: "Moderate", range: `${moderate} to under ${high}` },
      { band: "low", label: "Low", range: `under ${moderate}` },
    ],
    rules: [
      "Bands are demonstration values, not official thresholds.",
      `Ties and top scores under ${moderate} go to further review.`,
      `A material trade-off also goes to further review: the top option rates ${topMax} or less on a dimension where retain rates ${baselineMin} or more.`,
      "Strategic retention is kept where justified.",
      "No irreversible action is based on scores alone.",
    ],
    dataSources: [...DATA_SOURCES],
    limitations: [...LIMITATIONS],
    lessons: LESSONS.map((l) => ({ ...l })),
    sdgNote: SDG_NOTE,
  };
}
