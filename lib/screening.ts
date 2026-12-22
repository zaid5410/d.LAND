import { SCREENING_FACTORS, SCREENING_LEVELS, type Parcel, type ScreeningFactor, type ScreeningFinding, type ScreeningLevel } from "./types";

// Carbon and climate screening (ticket 45; ARCHITECTURE.md §10.11, D31).
//
// Pure and browser-safe. The screening is evidence for people to read when
// they rate sustainability: nothing here totals, averages or ranks the
// findings, and the decision engine never reads them. A condition with
// nothing recorded is "Not assessed", never low.

export const SCREENING_LABELS: Readonly<Record<ScreeningFactor, string>> = {
  vegetation: "Vegetation",
  soil: "Soil",
  drainage: "Drainage",
  flood_exposure: "Flood exposure",
  heat: "Heat",
  ecological_value: "Ecological value",
  surrounding_land_use: "Surrounding land use",
};

/** What high concern means for each condition. */
export const SCREENING_GUIDANCE: Readonly<Record<ScreeningFactor, string>> = {
  vegetation: "Dense or mature cover that clearing would remove",
  soil: "Carbon-rich, unstable or contaminated soil",
  drainage: "Standing water, blocked drains or no outlet",
  flood_exposure: "Frequent or deep flooding",
  heat: "Strong heat exposure, with little shade or tree cover",
  ecological_value: "Habitat, a water corridor or protected species",
  surrounding_land_use: "Neighbours that a change of use would strongly affect",
};

export const SCREENING_LEVEL_LABELS: Readonly<Record<ScreeningLevel, string>> = {
  low: "Low concern",
  moderate: "Moderate concern",
  high: "High concern",
};
export const NOT_ASSESSED = "Not assessed";

export function levelLabel(level: ScreeningLevel | null): string {
  return level === null ? NOT_ASSESSED : SCREENING_LEVEL_LABELS[level];
}

/** Shown wherever the screening is. */
export const SCREENING_NOTE = "This screening supports the sustainability rating. It is not a score and does not change the result.";

export interface ScreeningRow extends ScreeningFinding {
  factor: ScreeningFactor;
  label: string;
  levelLabel: string;
}

type Screened = Pick<Parcel, "screening">;

/** All seven conditions, in order, with "Not assessed" for any that has nothing recorded. */
export function screeningOf(parcel: Screened): ScreeningRow[] {
  return SCREENING_FACTORS.map((factor) => {
    const finding = parcel.screening?.[factor];
    const level = finding?.level ?? null;
    return {
      factor,
      label: SCREENING_LABELS[factor],
      level,
      levelLabel: levelLabel(level),
      reason: finding?.reason ?? "",
      evidenceIds: finding?.evidenceIds ?? [],
    };
  });
}

export interface ScreeningCoverage {
  assessed: number;
  notAssessed: number;
  /** "5 of 7 conditions assessed; 2 not assessed": what was looked at, not a result. */
  text: string;
}

/** How many of the conditions have a level. */
export function screeningCoverage(parcel: Screened): ScreeningCoverage {
  const assessed = screeningOf(parcel).filter((row) => row.level !== null).length;
  const notAssessed = SCREENING_FACTORS.length - assessed;
  const tail = notAssessed === 0 ? "" : `; ${notAssessed} not assessed`;
  return { assessed, notAssessed, text: `${assessed} of ${SCREENING_FACTORS.length} conditions assessed${tail}` };
}

/** The conditions whose finding cites `evidenceId`, by name. */
export function screeningCitationsOf(parcel: Screened, evidenceId: string): string[] {
  return screeningOf(parcel)
    .filter((row) => row.evidenceIds.includes(evidenceId))
    .map((row) => row.label);
}

// ---------------------------------------------------------------------------
// The Climate screening form
// ---------------------------------------------------------------------------

/** The longest reason, in characters. */
export const SCREENING_REASON_MAX = 500;

/** One condition as the form holds it: a blank level is "Not assessed". */
export interface ScreeningFindingForm {
  level: string;
  reason: string;
  /** Evidence IDs on the parcel. */
  evidence: string[];
}

export type ScreeningForm = Record<ScreeningFactor, ScreeningFindingForm>;

/** One message per field: `flood_exposure.level`, `.reason` or `.evidence`, or `form`. */
export type ScreeningEditErrors = Record<string, string>;

export type ScreeningEditResult =
  /** `screening` is absent when nothing is recorded for any condition. */
  | { ok: true; data: Pick<Parcel, "screening"> }
  | { ok: false; errors: ScreeningEditErrors };

export function screeningToForm(parcel: Screened): ScreeningForm {
  return Object.fromEntries(
    screeningOf(parcel).map((row) => [row.factor, { level: row.level ?? "", reason: row.reason, evidence: [...row.evidenceIds] }]),
  ) as ScreeningForm;
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const RELOAD = "The form could not be read. Reload the page and try again.";
const FINDING_KEYS = ["level", "reason", "evidence"] as const satisfies readonly (keyof ScreeningFindingForm)[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).every((key) => keys.includes(key)) && keys.every((key) => Object.hasOwn(record, key));
}

/**
 * Checks the Climate screening form (§9.4) against the parcel as stored.
 * `input` is untrusted. Every level needs a reason and at least one evidence
 * item, low concern included. A condition that is not assessed needs neither,
 * but if it cites evidence it needs a reason; with neither, it is left out.
 */
export function validateScreeningEdit(input: unknown, parcel: Pick<Parcel, "evidence">): ScreeningEditResult {
  if (!isRecord(input) || !hasOnlyKeys(input, SCREENING_FACTORS)) return { ok: false, errors: { form: RELOAD } };
  const errors: ScreeningEditErrors = {};
  const known = new Set(parcel.evidence.map((e) => e.id));
  const screening: Partial<Record<ScreeningFactor, ScreeningFinding>> = {};
  for (const factor of SCREENING_FACTORS) {
    const raw = input[factor];
    if (!isRecord(raw) || !hasOnlyKeys(raw, FINDING_KEYS) || typeof raw.reason !== "string") return { ok: false, errors: { form: RELOAD } };

    let level: ScreeningLevel | null | undefined;
    if (raw.level === "") level = null;
    else if ((SCREENING_LEVELS as readonly unknown[]).includes(raw.level)) level = raw.level as ScreeningLevel;
    else errors[`${factor}.level`] = "Choose a level from the list, or Not assessed.";

    const { evidence } = raw;
    let evidenceIds: string[] = [];
    if (!Array.isArray(evidence) || !evidence.every((id): id is string => typeof id === "string" && known.has(id))) {
      errors[`${factor}.evidence`] = "Cites evidence this parcel does not have. Choose the evidence from the list.";
    } else if (new Set(evidence).size !== evidence.length) {
      errors[`${factor}.evidence`] = "Cite each evidence item at most once.";
    } else {
      evidenceIds = [...evidence];
      if (level && evidenceIds.length === 0) errors[`${factor}.evidence`] = "Cite at least one evidence item for this level.";
    }

    const reason = raw.reason.trim();
    if (CONTROL.test(reason)) errors[`${factor}.reason`] = "Remove line breaks, tabs and other control characters.";
    else if ([...reason].length > SCREENING_REASON_MAX) errors[`${factor}.reason`] = `Use at most ${SCREENING_REASON_MAX} characters.`;
    else if (reason === "" && level) errors[`${factor}.reason`] = "Give a reason for this level.";
    else if (reason === "" && evidenceIds.length > 0) errors[`${factor}.reason`] = "Give a reason, or cite no evidence.";

    if (level !== undefined && (level !== null || reason !== "")) screening[factor] = { level, reason, evidenceIds };
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: Object.keys(screening).length === 0 ? {} : { screening } };
}

// ---------------------------------------------------------------------------
// The history line
// ---------------------------------------------------------------------------

/** Each change to the screening, one line each: "Screening, Flood exposure: Not assessed → High concern". */
export function describeScreeningChanges(before: Screened, after: Screened): string[] {
  const now = screeningOf(after);
  return screeningOf(before).flatMap((was, i) => {
    const is = now[i]!;
    if (was.level !== is.level) return [`Screening, ${was.label}: ${was.levelLabel} → ${is.levelLabel}`];
    const sameEvidence = JSON.stringify(was.evidenceIds) === JSON.stringify(is.evidenceIds);
    const parts = [was.reason !== is.reason && "reason", !sameEvidence && "evidence"].filter(Boolean);
    return parts.length > 0 ? [`Screening, ${was.label}: ${parts.join(" and ")} changed`] : [];
  });
}
