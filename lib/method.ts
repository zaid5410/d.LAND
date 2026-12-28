import { EMISSION_GUIDANCE, EMISSION_LABELS, unitOf } from "./carbon";
import { KL_IDLE_FIGURE, figureTotals, type IdleLandFigure } from "./config/kl-idle-figure";
import { PTP_IDLE_FIGURE, ptpFigureRows, ptpFigureTotals, type PtpIdleFigure } from "./config/ptp-idle-figure";
import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { SITE_TEXT, textLines } from "./config/site-text";
import { formatDate, formatHectares, formatPercent } from "./format";
import { GREEN_USE_GUIDANCE, GREEN_USE_LABELS } from "./green-use";
import { OUTCOME_LABELS, UTILISATION_LABELS } from "./overview";
import { NOT_ASSESSED, SCREENING_GUIDANCE, SCREENING_LABELS, SCREENING_LEVEL_LABELS } from "./screening";
import { DIMENSIONS, EMISSION_SOURCES, GREEN_USES, SCREENING_FACTORS, SCREENING_LEVELS, type Dimension, type Outcome, type Utilisation } from "./types";

// Content for the Method & limits screen (ticket 19; ARCHITECTURE.md §8.1,
// §10.1, §16).
//
// Every number on the page (weights, bands, rating scale, trade-off rule,
// version and status) comes from the scoring configuration passed in, so the
// documentation cannot drift from the code: change SCORING_CONFIG and the page
// changes with no other edit. From ticket 40 (D28) the "Data and provenance"
// and "Human oversight and limits" points are edited in the app (`site_text`)
// and passed in, as are the two learning figures, whose source lines are
// built from their rows; none of that can change the scoring. The rest is
// fixed explanatory text. Taxonomy descriptions are keyed by the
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

/** The carbon and climate screening section (ticket 45, D31). */
export interface ScreeningMethod {
  intro: string;
  /** The seven conditions, each with what high concern means. */
  conditions: Term[];
  /** "Not assessed" and the three levels, in words. */
  levels: Term[];
  notes: string[];
}

/** Likely emissions by option, in the same section of the page (ticket 46, D32). */
export interface EmissionsMethod {
  intro: string;
  /** The four sources, each with its unit. */
  sources: Term[];
  /** Measured reductions, possible reductions and resilience benefits. */
  kinds: Term[];
  notes: string[];
}

/** Green and interim use labels, in the same section of the page (ticket 47, D33). */
export interface GreenUseMethod {
  intro: string;
  labels: Term[];
  notes: string[];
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
  screening: ScreeningMethod;
  emissions: EmissionsMethod;
  greenUse: GreenUseMethod;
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
/** The Kuala Lumpur idle-land figure's line (ticket 33, D24), built from the figure so it follows it. */
function klFigureSourceLine(figure: IdleLandFigure): string {
  const { lots, ha } = figureTotals(figure);
  const { publisher, title, asOf } = figure.source;
  return (
    `One figure for learning only: ${lots} idle federal lots (${formatHectares(ha, 2)}) in ` +
    `${figure.state}, by ministry, from ${publisher}, “${title}” (${asOf === null ? "undated" : formatDate(asOf)}). ` +
    "Totals only, with no lot numbers or locations, and not for official use. Its lots are listed in the register as " +
    "estimated lots (ticket 36)."
  );
}

/** The PTP idle-land figure's line (ticket 34, D24), built from the figure so it follows it. */
function ptpFigureSourceLine(figure: PtpIdleFigure): string {
  const { lots, ha } = ptpFigureTotals(figure);
  const states = ptpFigureRows(figure).length;
  const { system, title, asOf } = figure.source;
  return (
    `A second figure for learning only: ${lots} idle federal lots (${formatHectares(ha, 2)}) held by ` +
    `${figure.holder} in ${states} states and federal territories, by state, from ${system}, “${title}” ` +
    `(status as at ${formatDate(asOf)}). A lot counts as idle when the list notes no federal development plan for it; ` +
    "rented lots are left out. Totals by state only, and not for official use. Its lots are listed in the register " +
    "as estimated lots, apart from the Kuala Lumpur figure's, which are different lots."
  );
}

const LESSONS: readonly Lesson[] = [
  { lesson: "Common objectives and coordinated mandates", whereItAppears: "Shared gates and named agency responsibilities" },
  { lesson: "Public value and opportunity cost", whereItAppears: "Retain baseline; fiscal and non-financial trade-offs" },
  { lesson: "Adaptive pathways under uncertainty", whereItAppears: "Risk flags, review triggers, flexibility before irreversible steps" },
  { lesson: "Accountable digital delivery", whereItAppears: "Bounded suggestions, human review, no automatic approvals" },
  { lesson: "Foresight and scenarios", whereItAppears: "Scenario comparison and future uncertainties" },
  { lesson: "Traceability", whereItAppears: "Evidence on every check; coded rules kept apart from legal authority" },
];

const SDG_NOTE = "Intended SDG contributions: 11, 12, 13, 16 and 17. These are aims, not demonstrated impact.";

// Fixed text in code, not editable: it says how the screening may be used.
const SCREENING_LEVEL_DESCRIPTIONS: Readonly<Record<(typeof SCREENING_LEVELS)[number], string>> = {
  low: "looked at, with evidence that it matters little here",
  moderate: "should be weighed when a change of use is considered",
  high: "should weigh heavily: something worth protecting, or a hazard",
};

const screeningMethod = (): ScreeningMethod => ({
  intro:
    "Each parcel can record seven land and climate conditions, each with a level of concern, a reason and evidence. They give people something to read when they rate environmental sustainability and climate resilience.",
  conditions: SCREENING_FACTORS.map((f) => ({ term: SCREENING_LABELS[f], description: `high concern means: ${SCREENING_GUIDANCE[f].toLowerCase()}` })),
  levels: [
    { term: NOT_ASSESSED, description: "nobody has looked yet; this never means low concern" },
    ...SCREENING_LEVELS.map((l) => ({ term: SCREENING_LEVEL_LABELS[l], description: SCREENING_LEVEL_DESCRIPTIONS[l] })),
  ],
  notes: [
    "The conditions and levels are illustrative and not validated.",
    "They feed no score: no rating, gate, weight or suggestion changes because of them, and they are never added up or ranked.",
    "Every finding and its evidence is synthetic.",
  ],
});

const terms = <K extends string>(labels: Readonly<Record<K, string>>, descriptions: Readonly<Record<K, string>>): Term[] =>
  (Object.keys(descriptions) as K[]).map((k) => ({ term: labels[k], description: descriptions[k] }));

/** The parts of the Method page edited in the app or read from the database (ticket 40, D28). */
export interface MethodContent {
  /** The `method.sources` text: the hand-written "Data and provenance" points, one per line. */
  sources: string;
  /** The `method.limits` text: the "Human oversight and limits" points, one per line. */
  limits: string;
  /** The two learning figures, whose source lines follow the hand-written points. */
  klFigure: IdleLandFigure;
  ptpFigure: PtpIdleFigure;
}

/** The defaults: what the page showed before ticket 40. */
export const DEFAULT_METHOD_CONTENT: MethodContent = {
  sources: SITE_TEXT["method.sources"].defaultValue,
  limits: SITE_TEXT["method.limits"].defaultValue,
  klFigure: KL_IDLE_FIGURE,
  ptpFigure: PTP_IDLE_FIGURE,
};

function emissionsMethod(): EmissionsMethod {
  return {
    intro:
      "The Scenarios page sets each option's likely emissions beside those of keeping the land as it is (retain), one source at a time, so the difference can be read before anyone commits to clearing or building.",
    sources: EMISSION_SOURCES.map((s) => ({ term: EMISSION_LABELS[s], description: `${EMISSION_GUIDANCE[s].toLowerCase()}, in ${unitOf(s)}` })),
    kinds: [
      {
        term: "Measured operational reductions",
        description: "from real before-and-after records of the assessment work, such as fewer duplicate site visits. There are none, and none can be entered",
      },
      {
        term: "Possible future reductions",
        description: "the sources where an option's estimate is lower than retain's. They are modelled, not measured",
      },
      { term: "Climate resilience benefits", description: "shade, flood storage, habitat and similar, in words and never in tonnes" },
    ],
    notes: [
      "Each figure is an estimate typed in by an administrator, in tonnes of CO₂ equivalent (tCO₂e), with a reason and evidence. d.LAND holds no emission factors and calculates no estimate.",
      "Land clearing, construction and infrastructure happen once; operations repeat every year. The two are never combined, because that would need an assumed lifetime.",
      "No total is given for an option: one headline carbon figure would work as a score. The three kinds of result are never added together either.",
      "A missing estimate is shown as not assessed, never as zero, and a difference is shown only when both sides have an estimate. Retain is not assumed to emit nothing.",
      "Carbon taken up by trees or soil is not taken off an option's emissions; it is described under climate resilience benefits.",
      "The figures are invented for this demonstration. They feed no score and change no rating, gate or result.",
    ],
  };
}

function greenUseMethod(): GreenUseMethod {
  return {
    intro:
      "Idle land is not always waiting to be built on. An option can carry one label for its main green or interim use, so that such uses are seen and compared like any other option.",
    labels: GREEN_USES.map((u) => ({ term: GREEN_USE_LABELS[u], description: GREEN_USE_GUIDANCE[u] })),
    notes: [
      "A label is not a pathway. The option keeps its pathway and goes through the same gates, ratings and comparison.",
      "A label earns no points and passes no check. A labelled option blocked at Gate 1 stays blocked.",
      "A disposal option cannot carry a label, because a buyer's use is not controlled. A temporary community use needs a review date.",
      "An option without a label has not been labelled by anyone. It does not mean a green use was ruled out.",
    ],
  };
}

/** Everything the Method page shows, built from the given scoring configuration and content. */
export function buildMethodView(config: ScoringConfig = SCORING_CONFIG, content: MethodContent = DEFAULT_METHOD_CONTENT): MethodView {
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
    screening: screeningMethod(),
    emissions: emissionsMethod(),
    greenUse: greenUseMethod(),
    dataSources: [...textLines(content.sources), klFigureSourceLine(content.klFigure), ptpFigureSourceLine(content.ptpFigure)],
    limitations: textLines(content.limits),
    lessons: LESSONS.map((l) => ({ ...l })),
    sdgNote: SDG_NOTE,
  };
}
