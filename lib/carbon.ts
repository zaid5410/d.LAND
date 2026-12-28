import { EMISSION_SOURCES, type EmissionEstimate, type EmissionSource, type LandOption, type Parcel } from "./types";

// Likely emissions by option, against the retain baseline (ticket 46;
// ARCHITECTURE.md §10.11, D32).
//
// Pure and browser-safe. Every figure is a typed estimate; a source with none
// is "Not assessed", never 0. Each source is compared on its own: nothing here
// adds up sources, one-off and yearly figures, or the three kinds of benefit,
// and the decision engine never calls this file.

export const EMISSION_LABELS: Readonly<Record<EmissionSource, string>> = {
  land_clearing: "Land clearing",
  construction: "Construction",
  infrastructure: "Infrastructure",
  operations: "Operations",
};

/** What each source covers. */
export const EMISSION_GUIDANCE: Readonly<Record<EmissionSource, string>> = {
  land_clearing: "Removing vegetation and disturbing soil",
  construction: "Materials and work for buildings",
  infrastructure: "Roads, drains, power and water to serve the site",
  operations: "Running the site each year, such as energy, transport and upkeep",
};

export type EmissionTiming = "one_off" | "yearly";
/** The timing fixes the unit, so the unit is never stored. */
export const EMISSION_TIMING: Readonly<Record<EmissionSource, EmissionTiming>> = {
  land_clearing: "one_off",
  construction: "one_off",
  infrastructure: "one_off",
  operations: "yearly",
};
export const EMISSION_UNITS: Readonly<Record<EmissionTiming, string>> = { one_off: "tCO₂e", yearly: "tCO₂e a year" };

/** The table's groups, in order. One-off and yearly figures always sit apart. */
export const EMISSION_GROUPS: readonly { timing: EmissionTiming; heading: string }[] = [
  { timing: "one_off", heading: "One-off emissions (tCO₂e)" },
  { timing: "yearly", heading: "Yearly emissions (tCO₂e a year)" },
];

export const NOT_ASSESSED = "Not assessed";
/** There is no measured record and nowhere to enter one before decision D26. */
export const MEASURED_REDUCTIONS = "Not assessed: nothing has been measured.";
export const EMISSIONS_NOTE = "These are modelled estimates from invented data. They are not a score and do not change the result.";
export const BENEFITS_NOTE = "These are three different kinds of result. They are never added together.";
export const NO_BENEFITS = "Not assessed: no climate resilience benefit has been recorded.";

export function unitOf(source: EmissionSource): string {
  return EMISSION_UNITS[EMISSION_TIMING[source]];
}

/** "120 tCO₂e", "4.5 tCO₂e a year" or "Not assessed". */
export function formatTonnes(value: number | null, source: EmissionSource): string {
  if (value === null) return NOT_ASSESSED;
  return `${value.toLocaleString("en-GB", { maximumFractionDigits: 2 })} ${unitOf(source)}`;
}

/** "30 tCO₂e more than retain", "2 tCO₂e a year less than retain" or "Same as retain". */
export function formatDifference(difference: number, source: EmissionSource): string {
  if (difference === 0) return "Same as retain";
  return `${formatTonnes(Math.abs(difference), source)} ${difference > 0 ? "more" : "less"} than retain`;
}

/** Whose estimate is missing, or that there is no retain option at all. */
export type NotCompared = "option" | "baseline" | "either" | "no_baseline";

export const NOT_COMPARED_TEXT: Readonly<Record<NotCompared, string>> = {
  option: "Not compared: not assessed for this option",
  baseline: "Not compared: not assessed for the baseline",
  either: "Not compared: not assessed for either",
  no_baseline: "Not compared: no retain option",
};

export type EmissionRow = {
  source: EmissionSource;
  /** The option's estimate, or null when it is not assessed. */
  option: number | null;
  /** The baseline's estimate, or null when it is not assessed or there is no baseline. */
  baseline: number | null;
} & (
  | { /** Option minus baseline. */ difference: number; notCompared: null }
  | { difference: null; notCompared: NotCompared }
);

type WithEmissions = Pick<LandOption, "emissions">;

/**
 * One row per source, in order: both estimates and their difference, or why
 * they are not compared. A difference needs both sides. `baseline` is null
 * when the parcel has no retain option.
 */
export function compareEmissions(option: WithEmissions, baseline: WithEmissions | null): EmissionRow[] {
  return EMISSION_SOURCES.map((source) => {
    const a = option.emissions?.[source]?.tonnesCo2e ?? null;
    const b = baseline?.emissions?.[source]?.tonnesCo2e ?? null;
    const sides = { source, option: a, baseline: b };
    // Figures have two decimal places, so the rounding only removes binary noise (0.3 - 0.1).
    if (a !== null && b !== null) return { ...sides, difference: Math.round((a - b) * 100) / 100, notCompared: null };
    const notCompared = baseline === null ? "no_baseline" : a === null && b === null ? "either" : a === null ? "option" : "baseline";
    return { ...sides, difference: null, notCompared };
  });
}

export interface FutureReduction {
  source: EmissionSource;
  /** How much lower the option's estimate is, in the source's own unit. Always above 0. */
  tonnes: number;
}

/** The sources where the option's estimate is lower than the baseline's. Modelled, listed apart and never summed. */
export function possibleFutureReductions(rows: readonly EmissionRow[]): FutureReduction[] {
  return rows.flatMap((row) => (row.difference !== null && row.difference < 0 ? [{ source: row.source, tonnes: -row.difference }] : []));
}

/**
 * What a list of possible reductions leaves out, in words: no source compared,
 * no lower estimate, or which sources are not compared. Null when every source
 * is compared and at least one is lower.
 */
export function reductionsNote(rows: readonly EmissionRow[]): string | null {
  if (rows.some((row) => row.notCompared === "no_baseline")) return "Not compared: this parcel has no retain option.";
  const missing = rows.filter((row) => row.notCompared !== null).map((row) => EMISSION_LABELS[row.source]);
  if (missing.length === rows.length) return "Not assessed: no source has an estimate for both this option and retain.";
  const notCompared = missing.length === 0 ? null : `Not compared: ${missing.join(", ")}.`;
  if (possibleFutureReductions(rows).length > 0) return notCompared;
  const none = `None: no ${missing.length === 0 ? "" : "compared "}estimate is lower than retain's.`;
  return notCompared === null ? none : `${none} ${notCompared}`;
}

/** Every source in order, with what is recorded for it: a reason and evidence can exist without a figure. */
export function emissionsOf(option: WithEmissions): (EmissionEstimate & { source: EmissionSource })[] {
  return EMISSION_SOURCES.map((source) => ({
    source,
    tonnesCo2e: option.emissions?.[source]?.tonnesCo2e ?? null,
    reason: option.emissions?.[source]?.reason ?? "",
    evidenceIds: option.emissions?.[source]?.evidenceIds ?? [],
  }));
}

// ---------------------------------------------------------------------------
// The history line
// ---------------------------------------------------------------------------

/** Each change to an option's emissions and benefits: "Land clearing emissions: Not assessed → 120 tCO₂e". */
export function describeCarbonChanges(
  before: Pick<LandOption, "emissions" | "resilienceBenefits">,
  after: Pick<LandOption, "emissions" | "resilienceBenefits">,
): string[] {
  const now = emissionsOf(after);
  const lines = emissionsOf(before).flatMap((was, i) => {
    const is = now[i]!;
    const name = `${EMISSION_LABELS[was.source]} emissions`;
    if (was.tonnesCo2e !== is.tonnesCo2e) {
      return [`${name}: ${formatTonnes(was.tonnesCo2e, was.source)} → ${formatTonnes(is.tonnesCo2e, is.source)}`];
    }
    const sameEvidence = JSON.stringify(was.evidenceIds) === JSON.stringify(is.evidenceIds);
    const parts = [was.reason !== is.reason && "reason", !sameEvidence && "evidence"].filter(Boolean);
    return parts.length > 0 ? [`${name}: ${parts.join(" and ")} changed`] : [];
  });
  if (JSON.stringify(before.resilienceBenefits ?? []) !== JSON.stringify(after.resilienceBenefits ?? [])) {
    lines.push("Climate resilience benefits changed");
  }
  return lines;
}

/** Whether going back to `original` would clear every estimate and benefit recorded now: the revert question says so. */
export function revertClearsCarbon(original: Pick<Parcel, "options"> | null, parcel: Pick<Parcel, "options">): boolean {
  const recorded = (p: Pick<Parcel, "options">) => p.options.some((o) => o.emissions !== undefined || o.resilienceBenefits !== undefined);
  return original !== null && !recorded(original) && recorded(parcel);
}
