import { BAND_LABELS, CHECK_STATUS_LABELS, GATE1_STATUS_LABELS } from "./assessment";
import { describeCarbonChanges, EMISSION_LABELS } from "./carbon";
import { isStateName, stateInfo } from "./config/geography";
import { isMinistryCode } from "./config/ministries";
import { DIMENSION_LABELS, PATHWAY_LABELS } from "./decision-engine";
import { formatDate } from "./format";
import { isInsideState } from "./geo/outline";
import {
  describeGreenUseChange,
  GREEN_USE_FIELD_LABEL,
  greenUseNeedsReviewDate,
  isGreenUse,
  NO_GREEN_USE,
  pathwayTakesGreenUse,
} from "./green-use";
import { OUTCOME_LABELS, RISK_KIND_LABELS } from "./overview";
import { FUNDING_LABELS } from "./scenarios";
import { describeScreeningChanges, SCREENING_LABELS, screeningCitationsOf } from "./screening";
import {
  DIMENSIONS,
  EMISSION_SOURCES,
  EMISSION_TONNES_MAX,
  PATHWAYS,
  SCREENING_FACTORS,
  type Check,
  type CheckStatus,
  type Dimension,
  type EmissionEstimate,
  type EmissionSource,
  type Evidence,
  type FundingStatus,
  type Gate2Result,
  type LandOption,
  type OptionAssessment,
  type Parcel,
  type ParcelRecommendation,
  type Pathway,
  type Rating,
  type Utilisation,
} from "./types";
import { isIsoDate, MALAYSIA_BOUNDS, UTILISATIONS, validateParcels } from "./validation";
import { isLandRecordRef, LAND_RECORD_REF_EXAMPLE, landRecordRefPrefix } from "./land-records/reference";

// Editing a parcel in the app (tickets 37 and 38; ARCHITECTURE.md §9.4, §10.7, D27).
//
// Layer 1 (data): pure, with no React, Next.js or database, so lib/db/ can run
// the same rules inside its transaction as the form shows, and the browser can
// run the outcome preview. The steps:
//
// 1. validateFactsEdit(input, state) (ticket 37) and validateOptionsEdit(input,
//    current) (ticket 38) turn untrusted form input (text, as the browser sends
//    it) into typed data, or one message per field.
// 2. validateParcelEdit(current, draft) checks the whole edited parcel: every
//    rule in validateParcels(), and the edit rules: the ID, state and estimate
//    marker are unchanged, an estimated lot's facts are unchanged (D25), cited
//    evidence is not removed, a parcel keeps at least one option, and each
//    option keeps its Gate 1 criteria.
// 3. describeParcelChanges(before, after) writes the history line.
// 4. compareOutcomes(before, after) says, in words, how a draft changes the
//    engine's outcome, for the preview (ticket 38).
// 5. validateNewParcelForm(input), nextParcelId(state, ids) and newParcel(id,
//    state, facts) add a parcel (ticket 39).

/** The facts the Facts form edits, in form order. State is shown but fixed: the parcel ID carries its code. */
export const FACT_FIELDS = [
  "district",
  "ministry",
  "areaHa",
  "utilisation",
  "titleStatus",
  "landRecordRef",
  "annualHoldingCostMyr",
  "indicativeValueMyr",
  "location",
] as const satisfies readonly (keyof Parcel)[];

export type FactField = (typeof FACT_FIELDS)[number];
export type ParcelFacts = Pick<Parcel, FactField>;

/** Names for the form and the history. */
export const FACT_LABELS: Readonly<Record<FactField, string>> = {
  district: "District",
  ministry: "Ministry",
  areaHa: "Area (ha)",
  utilisation: "Utilisation",
  titleStatus: "Title status",
  landRecordRef: "Land record reference",
  annualHoldingCostMyr: "Annual holding cost (RM)",
  indicativeValueMyr: "Indicative value (RM)",
  location: "Location",
};

const UTILISATION_NAMES: Readonly<Record<Utilisation, string>> = {
  idle: "Idle",
  underutilised: "Underutilised",
  utilised: "Utilised",
  unknown: "Unknown",
};

/** Longest district or title status, in characters. */
export const FACT_TEXT_MAX = 200;
/** Largest area an edit may give, in hectares: well above any federal parcel, to catch a slip of the keyboard. */
export const AREA_MAX_HA = 100_000;
/** Largest cost or value an edit may give, in ringgit. */
export const AMOUNT_MAX_MYR = 1_000_000_000_000;
/** Decimal places allowed. Coordinates are illustrative, rounded to 0.1° (about 11 km, §9.1). */
const AREA_DECIMALS = 6;
const AMOUNT_DECIMALS = 2;
const TONNES_DECIMALS = 2;
const COORDINATE_DECIMALS = 1;

/** Shown when a Facts save would change nothing. */
export const NOTHING_CHANGED = "Nothing to save: no fact was changed.";
/** Shown when an Options and evidence save would change nothing (ticket 38). */
export const NOTHING_TO_SAVE = "Nothing to save: nothing was changed.";
/** Shown when the database could not be reached or failed. */
export const EDIT_FAILED = "The change could not be saved, and nothing was changed. Try again in a moment.";
/** Shown when the parcel was removed (by a re-seed) while the page was open. */
export const PARCEL_GONE = "This parcel no longer exists. Go back to the land register to see the current list.";

/** The kinds of entry in a parcel's history, as the page names them. */
export type ChangeEventName = "update" | "undo" | "revert" | "create" | "archive" | "restore" | "report";
export const CHANGE_EVENT_LABELS: Readonly<Record<ChangeEventName, string>> = {
  update: "Edit",
  undo: "Undo",
  revert: "Revert to original",
  create: "Added",
  archive: "Archived",
  restore: "Restored",
  report: "Land report",
};

/**
 * Whether a history entry of this kind can be undone (ticket 39). Adding,
 * archiving and restoring cannot: Archive and Restore undo each other, and a
 * parcel added by mistake is archived. A land report (ticket 43) is undone like
 * an edit.
 */
export function canUndo(event: ChangeEventName): boolean {
  return event === "update" || event === "undo" || event === "revert" || event === "report";
}

// ---------------------------------------------------------------------------
// 1. The form
// ---------------------------------------------------------------------------

/** The Facts form's fields, as text. Blank means "not recorded" where that is allowed. */
export interface FactsForm {
  district: string;
  ministry: string;
  areaHa: string;
  utilisation: string;
  titleStatus: string;
  /** The mock MyLAND reference (ticket 44). Blank means none. */
  landRecordRef: string;
  annualHoldingCostMyr: string;
  indicativeValueMyr: string;
  lat: string;
  lng: string;
}

export type FactsFormField = keyof FactsForm;
const FORM_FIELDS = [
  "district",
  "ministry",
  "areaHa",
  "utilisation",
  "titleStatus",
  "landRecordRef",
  "annualHoldingCostMyr",
  "indicativeValueMyr",
  "lat",
  "lng",
] as const satisfies readonly FactsFormField[];

/** What the form submits: its fields and the parcel version they were loaded from. */
export interface FactsEditInput extends FactsForm {
  version: number;
}

/** One message per field. `location` is for the two coordinates together; `form` for anything else. */
export type FactsEditErrors = Partial<Record<FactsFormField | "version" | "location" | "form", string>>;

export interface FactsEdit {
  facts: ParcelFacts;
  version: number;
}

export type FactsEditResult = { ok: true; data: FactsEdit } | { ok: false; errors: FactsEditErrors };

/** The form's starting values for a parcel: numbers as typed, unknown as blank. */
export function factsToForm(parcel: ParcelFacts): FactsForm {
  return {
    district: parcel.district,
    ministry: parcel.ministry,
    areaHa: String(parcel.areaHa),
    utilisation: parcel.utilisation,
    titleStatus: parcel.titleStatus ?? "",
    landRecordRef: parcel.landRecordRef ?? "",
    annualHoldingCostMyr: parcel.annualHoldingCostMyr === null ? "" : String(parcel.annualHoldingCostMyr),
    indicativeValueMyr: parcel.indicativeValueMyr === null ? "" : String(parcel.indicativeValueMyr),
    lat: parcel.location === null ? "" : String(parcel.location.lat),
    lng: parcel.location === null ? "" : String(parcel.location.lng),
  };
}

// A plain decimal: digits, an optional point and more digits. Thousands may be
// grouped with commas ("1,250,000"). No exponents, spaces or currency signs.
const DECIMAL = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
const SIGNED_DECIMAL = /^-?\d+(?:\.\d+)?$/;
// C0 and C1 control characters, including NUL, tab and line breaks.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function decimals(text: string): number {
  const point = text.indexOf(".");
  return point === -1 ? 0 : text.length - point - 1;
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function parseText(raw: string, { required }: { required: boolean }): Parsed<string | null> {
  const value = raw.trim();
  if (value === "") return required ? { ok: false, error: "Enter a value." } : { ok: true, value: null };
  if (CONTROL.test(value)) return { ok: false, error: "Remove line breaks, tabs and other control characters." };
  if ([...value].length > FACT_TEXT_MAX) return { ok: false, error: `Use at most ${FACT_TEXT_MAX} characters.` };
  return { ok: true, value };
}

function parseAmount(
  raw: string,
  { required, max, places, positive, unit }: { required: boolean; max: number; places: number; positive: boolean; unit: string },
): Parsed<number | null> {
  const text = raw.trim();
  if (text === "") return required ? { ok: false, error: "Enter a value." } : { ok: true, value: null };
  if (!DECIMAL.test(text)) {
    return { ok: false, error: `Enter a number of ${unit} using digits, such as 2.5${positive ? "" : " or 0"}. Leave out units and signs.` };
  }
  const digits = text.replaceAll(",", "");
  if (decimals(digits) > places) return { ok: false, error: `Use at most ${places} decimal places.` };
  const value = Number(digits);
  if (positive && value <= 0) return { ok: false, error: "Must be greater than 0." };
  if (value > max) return { ok: false, error: `Must be at most ${max.toLocaleString("en-GB")}.` };
  return { ok: true, value };
}

function parseCoordinate(raw: string, min: number, max: number): Parsed<number> {
  const text = raw.trim();
  if (!SIGNED_DECIMAL.test(text)) return { ok: false, error: "Enter degrees as a number, such as 3.1." };
  if (decimals(text) > COORDINATE_DECIMALS) {
    return { ok: false, error: "Round to one decimal place: locations are illustrative, to about 11 km." };
  }
  const value = Number(text);
  if (value < min || value > max) return { ok: false, error: `Must be from ${min} to ${max}, inside Malaysia.` };
  return { ok: true, value };
}

/**
 * A land record reference (ticket 44, D30): blank means none (undefined).
 * Lower case is accepted and stored upper case. With a known `state`, the
 * reference must carry its code; without one (the Add form before a state is
 * chosen) only the form is checked.
 */
function parseLandRecordRef(raw: string, state: string): Parsed<string | undefined> {
  const value = raw.trim();
  if (value === "") return { ok: true, value: undefined };
  if (CONTROL.test(value)) return { ok: false, error: "Remove line breaks, tabs and other control characters." };
  const ref = value.toUpperCase();
  const prefix = landRecordRefPrefix(state);
  if (!isLandRecordRef(ref)) {
    return {
      ok: false,
      error: `Use the mock form ${prefix ?? "MOCK-<state code>-"}nnnnn, with five digits, such as ${prefix ? `${prefix}00001` : LAND_RECORD_REF_EXAMPLE}. Leave blank if there is none.`,
    };
  }
  if (prefix !== null && !ref.startsWith(prefix)) {
    return { ok: false, error: `Use this parcel's own state code: the reference starts with ${prefix}.` };
  }
  return { ok: true, value: ref };
}

function parseVersion(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) return null;
  return raw;
}

/**
 * Checks the Facts form (§9.4, ticket 37). `state` is the parcel's own state,
 * which does not change: a location must fall inside its outline on the map.
 * Text is trimmed; blank title status, costs and location mean "not recorded"
 * (`null`), never 0 or empty text. Unknown fields are refused, so nothing but
 * the facts can be sent this way.
 */
export function validateFactsEdit(input: unknown, state: string): FactsEditResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, errors: { form: "The form could not be read. Reload the page and try again." } };
  }
  const record = input as Record<string, unknown>;
  const known: readonly string[] = [...FORM_FIELDS, "version"];
  if (Object.keys(record).some((key) => !known.includes(key))) {
    return { ok: false, errors: { form: "The form sent a field it should not. Reload the page and try again." } };
  }

  const errors: FactsEditErrors = {};
  const text = (field: FactsFormField): string => {
    const value = record[field];
    if (typeof value === "string") return value;
    errors[field] = "Enter a value.";
    return "";
  };
  const take = <T>(field: FactsFormField, parsed: Parsed<T>): T | undefined => {
    if (parsed.ok) return parsed.value;
    errors[field] ??= parsed.error;
    return undefined;
  };

  const district = take("district", parseText(text("district"), { required: true }));
  const ministryText = text("ministry").trim();
  if (!isMinistryCode(ministryText)) errors.ministry ??= "Choose a ministry from the list.";
  const areaHa = take(
    "areaHa",
    parseAmount(text("areaHa"), { required: true, max: AREA_MAX_HA, places: AREA_DECIMALS, positive: true, unit: "hectares" }),
  );
  const utilisationText = text("utilisation").trim();
  const utilisation = (UTILISATIONS as readonly string[]).includes(utilisationText) ? (utilisationText as Utilisation) : null;
  if (utilisation === null) errors.utilisation ??= "Choose a utilisation from the list.";
  const titleStatus = take("titleStatus", parseText(text("titleStatus"), { required: false }));
  const landRecordRef = take("landRecordRef", parseLandRecordRef(text("landRecordRef"), state));
  const amount = { required: false, max: AMOUNT_MAX_MYR, places: AMOUNT_DECIMALS, positive: false, unit: "ringgit" } as const;
  const annualHoldingCostMyr = take("annualHoldingCostMyr", parseAmount(text("annualHoldingCostMyr"), amount));
  const indicativeValueMyr = take("indicativeValueMyr", parseAmount(text("indicativeValueMyr"), amount));

  let location: ParcelFacts["location"] | undefined = null;
  const latText = text("lat").trim();
  const lngText = text("lng").trim();
  if (latText === "" && lngText === "") {
    location = null;
  } else if (latText === "" || lngText === "") {
    location = undefined;
    errors.location ??= "Enter both latitude and longitude, or leave both blank if the location is not recorded.";
  } else {
    const { minLat, maxLat, minLng, maxLng } = MALAYSIA_BOUNDS;
    const lat = take("lat", parseCoordinate(latText, minLat, maxLat));
    const lng = take("lng", parseCoordinate(lngText, minLng, maxLng));
    if (lat === undefined || lng === undefined) {
      location = undefined;
    } else if (!isInsideState(state, lng, lat)) {
      location = undefined;
      errors.location ??= `This point is outside ${state} on the state map. Choose a point inside the parcel's own state.`;
    } else {
      location = { lat, lng };
    }
  }

  const version = parseVersion(record.version);
  if (version === null) errors.version = "The form is out of date. Reload the page and try again.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      facts: {
        district: district!,
        ministry: ministryText,
        areaHa: areaHa!,
        utilisation: utilisation!,
        titleStatus: titleStatus ?? null,
        annualHoldingCostMyr: annualHoldingCostMyr ?? null,
        indicativeValueMyr: indicativeValueMyr ?? null,
        location: location ?? null,
        // Absent, not undefined, when there is none, as in data/parcels.json.
        ...(landRecordRef === undefined ? {} : { landRecordRef }),
      },
      version: version!,
    },
  };
}

// ---------------------------------------------------------------------------
// 2. The whole edited parcel
// ---------------------------------------------------------------------------

/**
 * JSON with object keys sorted, so two parcels compare equal however their
 * keys are ordered (Postgres `jsonb` reorders them). `undefined` properties
 * are left out, as JSON leaves them out.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function same(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** The facts of a parcel, and nothing else. */
export function pickFacts(parcel: ParcelFacts): ParcelFacts {
  return {
    district: parcel.district,
    ministry: parcel.ministry,
    areaHa: parcel.areaHa,
    utilisation: parcel.utilisation,
    titleStatus: parcel.titleStatus,
    annualHoldingCostMyr: parcel.annualHoldingCostMyr,
    indicativeValueMyr: parcel.indicativeValueMyr,
    location: parcel.location === null ? null : { lat: parcel.location.lat, lng: parcel.location.lng },
    ...(parcel.landRecordRef === undefined ? {} : { landRecordRef: parcel.landRecordRef }),
  };
}

/**
 * `parcel` with its facts replaced by `facts`, every other field kept. A fact
 * that is absent from `facts` is absent from the result: a cleared land record
 * reference (ticket 44) is removed, not kept from `parcel`.
 */
export function withFacts<P extends Parcel>(parcel: P, facts: ParcelFacts): P {
  const rest: P = { ...parcel };
  for (const field of FACT_FIELDS) delete rest[field];
  return { ...rest, ...pickFacts(facts) };
}

/** Whether two parcels have the same facts. */
export function sameFacts(a: ParcelFacts, b: ParcelFacts): boolean {
  return same(pickFacts(a), pickFacts(b));
}

export type ParcelEditResult = { ok: true; data: Parcel } | { ok: false; errors: string[] };

/** Where the climate screening (ticket 45) cites an evidence ID, in words, for messages. `screening` is untrusted. */
function screeningCitations(screening: unknown, evidenceId: string): string[] {
  if (typeof screening !== "object" || screening === null) return [];
  return SCREENING_FACTORS.flatMap((factor) => {
    const finding = (screening as Record<string, { evidenceIds?: unknown } | null | undefined>)[factor];
    return Array.isArray(finding?.evidenceIds) && finding.evidenceIds.includes(evidenceId)
      ? [`the ${SCREENING_LABELS[factor]} screening`]
      : [];
  });
}

/** Where a check, rating or emissions estimate cites an evidence ID, in words, for messages. */
function citationsOf(options: unknown, evidenceId: string): string[] {
  if (!Array.isArray(options)) return [];
  const found: string[] = [];
  for (const option of options as unknown[]) {
    if (typeof option !== "object" || option === null) continue;
    const { id, checks, ratings, emissions } = option as { id?: unknown; checks?: unknown; ratings?: unknown; emissions?: unknown };
    const name = typeof id === "string" ? id : "an option";
    if (Array.isArray(checks)) {
      for (const check of checks as unknown[]) {
        const c = check as { criterion?: unknown; evidenceIds?: unknown } | null;
        if (Array.isArray(c?.evidenceIds) && c.evidenceIds.includes(evidenceId)) {
          found.push(`option ${name}'s ${typeof c.criterion === "string" ? c.criterion : "Gate 1"} check`);
        }
      }
    }
    if (typeof ratings === "object" && ratings !== null) {
      for (const dimension of DIMENSIONS) {
        const r = (ratings as Record<string, { evidenceIds?: unknown } | undefined>)[dimension];
        if (Array.isArray(r?.evidenceIds) && r.evidenceIds.includes(evidenceId)) {
          found.push(`option ${name}'s ${DIMENSION_LABELS[dimension]} rating`);
        }
      }
    }
    if (typeof emissions === "object" && emissions !== null) {
      for (const source of EMISSION_SOURCES) {
        const e = (emissions as Record<string, { evidenceIds?: unknown } | null | undefined>)[source];
        if (Array.isArray(e?.evidenceIds) && e.evidenceIds.includes(evidenceId)) {
          found.push(`option ${name}'s ${EMISSION_LABELS[source]} emissions estimate`);
        }
      }
    }
  }
  return found;
}

/** Evidence on `current` that `draft` removes while still citing it, in words. */
function removedButCited(current: Parcel, draft: unknown): string[] {
  if (typeof draft !== "object" || draft === null) return [];
  const { evidence, options, screening } = draft as { evidence?: unknown; options?: unknown; screening?: unknown };
  if (!Array.isArray(evidence)) return [];
  const kept = new Set(evidence.map((e) => (typeof e === "object" && e !== null ? (e as { id?: unknown }).id : undefined)));
  return current.evidence
    .filter((e) => !kept.has(e.id))
    .flatMap((e) => {
      const where = [...citationsOf(options, e.id), ...screeningCitations(screening, e.id)];
      return where.length === 0 ? [] : [`Evidence ${e.id} cannot be removed: ${joinAnd(where)} still ${where.length === 1 ? "cites" : "cite"} it.`];
    });
}

function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** A generated evidence ID: E1, E2, … (ticket 38). */
const EVIDENCE_ID = /^E([1-9]\d{0,5})$/;

/**
 * Checks a whole edited parcel against the stored one before it is written
 * (§9.4, D27). `draft` is untrusted: a form's data on top of the stored
 * parcel, or a snapshot from the change log or `parcel_originals`. The rules,
 * besides everything validateParcels() checks:
 * - the ID, state and estimate marker never change;
 * - an estimated lot's facts do not change (D25);
 * - a location is rounded to one decimal place and inside the parcel's state;
 * - evidence that a check, a rating (ticket 38), the climate screening
 *   (ticket 45) or an emissions estimate (ticket 46) still cites is not removed;
 * - the parcel keeps at least one option;
 * - an option the parcel already has keeps its Gate 1 criteria, in order; a
 *   new option has the six fixed criteria (GATE1_CRITERIA);
 * - a new option's ID is made from the parcel ID, and a new evidence ID has
 *   the generated form E<n>: neither is ever typed.
 */
export function validateParcelEdit(current: Parcel, draft: unknown): ParcelEditResult {
  const cited = removedButCited(current, draft);
  const result = validateParcels([draft]);
  if (!result.ok) {
    const generic = result.issues
      .filter((issue) => issue.severity === "error")
      // The friendlier message above already says which citations are left.
      .filter((issue) => cited.length === 0 || !/which is not on this parcel$/.test(issue.message))
      .map((issue) => `${issue.path.replace(/^parcels\[0\]\.?/, "") || "parcel"}: ${issue.message}`);
    return { ok: false, errors: [...cited, ...generic] };
  }
  const parcel = result.data[0]!;
  const errors: string[] = [];
  if (parcel.id !== current.id) errors.push("The parcel ID cannot change.");
  if (parcel.state !== current.state) errors.push("The state cannot change: the parcel ID carries its code.");
  if (parcel.estimateOf !== current.estimateOf) errors.push("Whether a parcel is an estimated lot cannot change.");
  if (current.estimateOf !== undefined && !sameFacts(parcel, current)) {
    errors.push("An estimated lot's facts cannot be changed: they come from a learning figure's totals (D25).");
  }
  if (parcel.location !== null) {
    const { lat, lng } = parcel.location;
    if (decimals(String(lat)) > COORDINATE_DECIMALS || decimals(String(lng)) > COORDINATE_DECIMALS) {
      errors.push("The location must be rounded to one decimal place.");
    } else if (!isInsideState(parcel.state, lng, lat)) {
      errors.push(`The location must be inside ${parcel.state} on the state map.`);
    }
  }
  if (parcel.options.length === 0) errors.push("A parcel needs at least one option.");
  const currentOptions = new Map(current.options.map((o) => [o.id, o]));
  for (const option of parcel.options) {
    const before = currentOptions.get(option.id);
    const criteria = option.checks.map((c) => c.criterion);
    if (before) {
      if (!same(criteria, before.checks.map((c) => c.criterion))) {
        errors.push(`Option ${option.id}: the Gate 1 criteria cannot be changed, added or removed.`);
      }
    } else {
      if (!option.id.startsWith(`${parcel.id}-`)) errors.push(`Option ${option.id}: a new option's ID is made from the parcel ID.`);
      if (!same(criteria, GATE1_CRITERIA)) {
        errors.push(`Option ${option.id}: a new option has the six Gate 1 criteria, in order (${GATE1_CRITERIA.join(", ")}).`);
      }
    }
  }
  const currentEvidence = new Set(current.evidence.map((e) => e.id));
  for (const evidence of parcel.evidence) {
    if (!currentEvidence.has(evidence.id) && !EVIDENCE_ID.test(evidence.id)) {
      errors.push(`Evidence ${evidence.id}: a new evidence ID has the form E1, E2 and so on.`);
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, data: parcel };
}

/** Whether two parcels are the same in every field. */
export function sameParcel(a: Parcel, b: Parcel): boolean {
  return same(a, b);
}

// ---------------------------------------------------------------------------
// 3. The history line
// ---------------------------------------------------------------------------

const NOT_RECORDED = "Not recorded";

function showFact(field: FactField, parcel: ParcelFacts): string {
  switch (field) {
    case "areaHa":
      return `${parcel.areaHa.toLocaleString("en-GB", { maximumFractionDigits: AREA_DECIMALS })} ha`;
    case "utilisation":
      return UTILISATION_NAMES[parcel.utilisation];
    case "annualHoldingCostMyr":
    case "indicativeValueMyr": {
      const value = parcel[field];
      return value === null ? NOT_RECORDED : `RM ${value.toLocaleString("en-GB", { maximumFractionDigits: AMOUNT_DECIMALS })}`;
    }
    case "location":
      return parcel.location === null ? NOT_RECORDED : `${parcel.location.lat}° N, ${parcel.location.lng}° E`;
    case "titleStatus":
      return parcel.titleStatus ?? NOT_RECORDED;
    case "landRecordRef":
      return parcel.landRecordRef ?? "None";
    default:
      return parcel[field];
  }
}

/** One "Label: before → after" line per changed fact, in form order. Empty when nothing changed. */
export function describeFactChanges(before: ParcelFacts, after: ParcelFacts): string[] {
  return FACT_FIELDS.filter((field) => !same(before[field], after[field])).map(
    (field) => `${FACT_LABELS[field].replace(/ \((ha|RM)\)$/, "")}: ${showFact(field, before)} → ${showFact(field, after)}`,
  );
}

// ---------------------------------------------------------------------------
// 4. Options, checks, ratings and evidence (ticket 38)
// ---------------------------------------------------------------------------

/**
 * The six Gate 1 criteria every option is checked against, in order. They are
 * fixed: an administrator changes a check's status, reason and evidence, never
 * its criterion. Every parcel in data/parcels.json uses exactly these.
 */
export const GATE1_CRITERIA = [
  "Ownership",
  "Title conditions",
  "Statutory powers",
  "Planning restrictions",
  "Environmental constraints",
  "Rights and encroachment",
] as const;

/** Longest option or evidence text, reason or list item, in characters. */
export const OPTION_TEXT_MAX = 500;
/** Most items in one of an option's lists (risks, impacts, agencies, approvals). */
export const LIST_ITEMS_MAX = 20;
/** Most options on one parcel. */
export const OPTIONS_MAX = 6;
/** Most evidence items on one parcel. */
export const EVIDENCE_MAX = 30;
/** A new option's next action, until someone records a better one. */
export const NEW_OPTION_NEXT_ACTION = "Assess this option";

export const CHECK_STATUSES: readonly CheckStatus[] = ["pass", "fail", "unknown", "not_applicable"];
export const FUNDING_STATUSES: readonly FundingStatus[] = ["identified", "unconfirmed", "not_required"];

/** The option fields edited as one item per line. */
export const OPTION_LIST_FIELDS = ["risks", "nonMonetisedImpacts", "consultedAgencies", "requiredApprovals"] as const;
export type OptionListField = (typeof OPTION_LIST_FIELDS)[number];

export const OPTION_FIELD_LABELS = {
  pathway: "Pathway",
  capitalCostMyr: "Capital cost (RM)",
  annualNetCostMyr: "Annual net cost (RM)",
  fundingStatus: "Funding status",
  leadAgency: "Lead agency",
  nextAction: "Next action",
  reviewDate: "Review date",
  risks: "Risks",
  nonMonetisedImpacts: "Non-monetised impacts",
  consultedAgencies: "Consulted agencies",
  requiredApprovals: "Required approvals",
  resilienceBenefits: "Climate resilience benefits",
  greenUse: GREEN_USE_FIELD_LABEL,
} as const satisfies Partial<Record<keyof LandOption, string>>;

/**
 * One evidence item, as the form holds it. `key` names it for citations
 * while the form is open: the evidence ID for a stored item, or a temporary
 * key such as `new-1` for an added one, whose ID is generated on save.
 */
export interface EvidenceForm {
  key: string;
  /** The stored ID, or null for an item added in this form. */
  id: string | null;
  description: string;
  source: string;
  /** YYYY-MM-DD, or blank when not recorded. */
  asOf: string;
}

/** One Gate 1 check. Its criterion is fixed by its position. `evidence` holds evidence keys. */
export interface CheckForm {
  status: string;
  reason: string;
  evidence: string[];
}

/** One rating: `value` is "0" to "5", or blank for unknown. */
export interface RatingForm {
  value: string;
  reason: string;
  evidence: string[];
}

/** One source's likely emissions (ticket 46): a blank `tonnes` means not assessed. */
export interface EmissionForm {
  tonnes: string;
  reason: string;
  evidence: string[];
}

export interface OptionForm {
  /** Names the option in the form; the option ID for a stored one. */
  key: string;
  /** The stored ID, or null for an option added in this form. */
  id: string | null;
  pathway: string;
  capitalCostMyr: string;
  annualNetCostMyr: string;
  fundingStatus: string;
  leadAgency: string;
  nextAction: string;
  reviewDate: string;
  /** One item per line. */
  risks: string;
  nonMonetisedImpacts: string;
  consultedAgencies: string;
  requiredApprovals: string;
  checks: CheckForm[];
  ratings: Record<Dimension, RatingForm>;
  emissions: Record<EmissionSource, EmissionForm>;
  /** One benefit per line, in words. */
  resilienceBenefits: string;
  /** One of GREEN_USES, or blank for none (ticket 47). */
  greenUse: string;
}

export interface OptionsForm {
  evidence: EvidenceForm[];
  options: OptionForm[];
}

/** What the Options and evidence form submits. */
export interface OptionsEditInput extends OptionsForm {
  version: number;
}

/**
 * Field-level messages keyed by the field's path in the form, such as
 * `evidence.2.description`, `options.1.checks.4.reason`,
 * `options.0.ratings.readiness.value` or
 * `options.0.emissions.operations.tonnes`. `form` is for the whole form,
 * `version` for a stale or missing version, `evidence` and `options` for
 * the lists themselves.
 */
export type OptionsEditErrors = Record<string, string>;

export interface OptionsEdit {
  evidence: Evidence[];
  options: LandOption[];
  version: number;
}

export type OptionsEditResult = { ok: true; data: OptionsEdit } | { ok: false; errors: OptionsEditErrors };

const amountText = (value: number | null): string => (value === null ? "" : String(value));

const emissionsForm = (of: (source: EmissionSource) => EmissionForm): Record<EmissionSource, EmissionForm> =>
  Object.fromEntries(EMISSION_SOURCES.map((source) => [source, of(source)])) as Record<EmissionSource, EmissionForm>;

/** The form's starting values for a parcel's options and evidence. */
export function optionsToForm(parcel: Pick<Parcel, "evidence" | "options">): OptionsForm {
  return {
    evidence: parcel.evidence.map((e) => ({ key: e.id, id: e.id, description: e.description, source: e.source, asOf: e.asOf ?? "" })),
    options: parcel.options.map((o) => ({
      key: o.id,
      id: o.id,
      pathway: o.pathway,
      capitalCostMyr: amountText(o.capitalCostMyr),
      annualNetCostMyr: amountText(o.annualNetCostMyr),
      fundingStatus: o.fundingStatus,
      leadAgency: o.leadAgency ?? "",
      nextAction: o.nextAction,
      reviewDate: o.reviewDate ?? "",
      risks: o.risks.join("\n"),
      nonMonetisedImpacts: o.nonMonetisedImpacts.join("\n"),
      consultedAgencies: o.consultedAgencies.join("\n"),
      requiredApprovals: o.requiredApprovals.join("\n"),
      checks: o.checks.map((c) => ({ status: c.status, reason: c.reason, evidence: [...c.evidenceIds] })),
      ratings: Object.fromEntries(
        DIMENSIONS.map((d) => {
          const r = o.ratings[d];
          return [d, { value: r.value === null ? "" : String(r.value), reason: r.reason, evidence: [...r.evidenceIds] }];
        }),
      ) as Record<Dimension, RatingForm>,
      emissions: emissionsForm((source) => {
        const e = o.emissions?.[source];
        return { tonnes: amountText(e?.tonnesCo2e ?? null), reason: e?.reason ?? "", evidence: [...(e?.evidenceIds ?? [])] };
      }),
      resilienceBenefits: (o.resilienceBenefits ?? []).join("\n"),
      greenUse: o.greenUse ?? "",
    })),
  };
}

/** A new option as the form adds it: every check and rating unknown (ticket 38), no emissions assessed (ticket 46) and no label (ticket 47). */
export function newOptionForm(key: string, pathway: Pathway): OptionForm {
  return {
    key,
    id: null,
    pathway,
    capitalCostMyr: "",
    annualNetCostMyr: "",
    fundingStatus: "unconfirmed",
    leadAgency: "",
    nextAction: NEW_OPTION_NEXT_ACTION,
    reviewDate: "",
    risks: "",
    nonMonetisedImpacts: "",
    consultedAgencies: "",
    requiredApprovals: "",
    checks: GATE1_CRITERIA.map(() => ({ status: "unknown", reason: "", evidence: [] })),
    ratings: Object.fromEntries(DIMENSIONS.map((d): [Dimension, RatingForm] => [d, { value: "", reason: "", evidence: [] }])) as Record<Dimension, RatingForm>,
    emissions: emissionsForm(() => ({ tonnes: "", reason: "", evidence: [] })),
    resilienceBenefits: "",
    greenUse: "",
  };
}

/** A new evidence item as the form adds it. */
export function newEvidenceForm(key: string): EvidenceForm {
  return { key, id: null, description: "", source: "", asOf: "" };
}

/** The next free generated evidence ID, after every E<n> in `ids`. */
export function nextEvidenceId(ids: Iterable<string>, after = 0): string {
  let max = after;
  for (const id of ids) {
    const match = EVIDENCE_ID.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `E${max + 1}`;
}

/** A new option's ID: `<parcel id>-<pathway>`, with -2, -3 … when taken. */
export function newOptionId(parcelId: string, pathway: Pathway, taken: ReadonlySet<string>): string {
  const base = `${parcelId}-${pathway.replaceAll("_", "-")}`;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

const FORM_KEY = /^[A-Za-z0-9-]{1,80}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).every((key) => keys.includes(key)) && keys.every((key) => Object.hasOwn(record, key));
}

function parseLongText(raw: unknown, { required }: { required: boolean }): Parsed<string | null> {
  if (typeof raw !== "string") return { ok: false, error: "Enter a value." };
  const value = raw.trim();
  if (value === "") return required ? { ok: false, error: "Enter a value." } : { ok: true, value: null };
  if (CONTROL.test(value)) return { ok: false, error: "Remove line breaks, tabs and other control characters." };
  if ([...value].length > OPTION_TEXT_MAX) return { ok: false, error: `Use at most ${OPTION_TEXT_MAX} characters.` };
  return { ok: true, value };
}

function parseDate(raw: unknown): Parsed<string | null> {
  if (typeof raw !== "string") return { ok: false, error: "Enter a date." };
  const value = raw.trim();
  if (value === "") return { ok: true, value: null };
  return isIsoDate(value) ? { ok: true, value } : { ok: false, error: "Enter a real date as YYYY-MM-DD, such as 2026-12-07, or leave it blank." };
}

function parseSignedAmount(raw: unknown): Parsed<number | null> {
  if (typeof raw !== "string") return { ok: false, error: "Enter a value." };
  const text = raw.trim();
  const negative = text.startsWith("-");
  const parsed = parseAmount(negative ? text.slice(1) : text, {
    required: false,
    max: AMOUNT_MAX_MYR,
    places: AMOUNT_DECIMALS,
    positive: false,
    unit: "ringgit",
  });
  if (!parsed.ok) {
    return negative || text === "" ? parsed : { ok: false, error: parsed.error.replace("Leave out units and signs.", "Use a minus sign for a net income.") };
  }
  if (negative && parsed.value === null) return { ok: false, error: "Enter a number after the minus sign." };
  return { ok: true, value: negative && parsed.value !== null ? -parsed.value : parsed.value };
}

function parseTonnes(raw: unknown): Parsed<number | null> {
  if (typeof raw !== "string") return { ok: false, error: "Enter a value." };
  if (raw.trim().startsWith("-")) {
    return { ok: false, error: "An estimate cannot be negative. Describe carbon taken up by trees or soil under Climate resilience benefits." };
  }
  return parseAmount(raw, { required: false, max: EMISSION_TONNES_MAX, places: TONNES_DECIMALS, positive: false, unit: "tonnes" });
}

function parseList(raw: unknown): Parsed<string[]> {
  if (typeof raw !== "string") return { ok: false, error: "Enter one item per line." };
  const items = raw
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (items.length > LIST_ITEMS_MAX) return { ok: false, error: `List at most ${LIST_ITEMS_MAX} items, one per line.` };
  if (items.some((item) => CONTROL.test(item))) return { ok: false, error: "Remove tabs and other control characters." };
  if (items.some((item) => [...item].length > OPTION_TEXT_MAX)) {
    return { ok: false, error: `Keep each item to at most ${OPTION_TEXT_MAX} characters.` };
  }
  return { ok: true, value: items };
}

const EVIDENCE_FORM_KEYS = ["key", "id", "description", "source", "asOf"] as const satisfies readonly (keyof EvidenceForm)[];
const OPTION_FORM_KEYS = [
  "key",
  "id",
  "pathway",
  "capitalCostMyr",
  "annualNetCostMyr",
  "fundingStatus",
  "leadAgency",
  "nextAction",
  "reviewDate",
  ...OPTION_LIST_FIELDS,
  "checks",
  "ratings",
  "emissions",
  "resilienceBenefits",
  "greenUse",
] as const satisfies readonly (keyof OptionForm)[];
const CHECK_FORM_KEYS = ["status", "reason", "evidence"] as const satisfies readonly (keyof CheckForm)[];
const EMISSION_FORM_KEYS = ["tonnes", "reason", "evidence"] as const satisfies readonly (keyof EmissionForm)[];
const RATING_FORM_KEYS = ["value", "reason", "evidence"] as const satisfies readonly (keyof RatingForm)[];

const RELOAD = "The form could not be read. Reload the page and try again.";

/**
 * Checks the Options and evidence form (§9.4, ticket 38) against the parcel as
 * stored. Text is trimmed; a blank rating means unknown (`null`), and a blank
 * date, amount or lead agency means not recorded. New evidence and options get
 * generated IDs here (never typed); citations name evidence by its form key,
 * so a check can cite an item added in the same save. Each option keeps the
 * Gate 1 criteria it has (a new one gets GATE1_CRITERIA): the form sends only
 * each check's status, reason and evidence, by position. A blank emissions
 * figure (ticket 46) means not assessed; any figure, 0 included, needs a reason
 * and evidence, and a source with nothing entered is left out. A blank green or
 * interim use (ticket 47) means no label; a disposal option cannot have one, and
 * a temporary community use needs a review date.
 */
export function validateOptionsEdit(input: unknown, current: Parcel): OptionsEditResult {
  if (!isRecord(input) || !hasOnlyKeys(input, ["evidence", "options", "version"])) {
    return { ok: false, errors: { form: RELOAD } };
  }
  const errors: OptionsEditErrors = {};
  const version = parseVersion(input.version);
  if (version === null) errors.version = "The form is out of date. Reload the page and try again.";
  if (!Array.isArray(input.evidence) || !Array.isArray(input.options)) return { ok: false, errors: { form: RELOAD } };

  const take = <T>(path: string, parsed: Parsed<T>): T | undefined => {
    if (parsed.ok) return parsed.value;
    errors[path] ??= parsed.error;
    return undefined;
  };

  // --- Evidence --------------------------------------------------------------
  const rawEvidence: unknown[] = input.evidence;
  if (rawEvidence.length > EVIDENCE_MAX) errors.evidence = `Keep at most ${EVIDENCE_MAX} evidence items on a parcel.`;
  const storedEvidence = new Set(current.evidence.map((e) => e.id));
  const keyToId = new Map<string, string>();
  const evidence: Evidence[] = [];
  const keptEvidenceIds = rawEvidence
    .map((item) => (isRecord(item) && typeof item.id === "string" ? item.id : null))
    .filter((id): id is string => id !== null);
  // A new item never takes the ID of one removed in the same save, or ever stored.
  let lastEvidence = Number(nextEvidenceId([...storedEvidence, ...keptEvidenceIds]).slice(1)) - 1;
  const seenIds = new Set<string>();
  for (const [i, item] of rawEvidence.entries()) {
    const path = `evidence.${i}`;
    if (!isRecord(item) || !hasOnlyKeys(item, EVIDENCE_FORM_KEYS) || typeof item.key !== "string" || !FORM_KEY.test(item.key)) {
      return { ok: false, errors: { form: RELOAD } };
    }
    if (keyToId.has(item.key)) return { ok: false, errors: { form: RELOAD } };
    let id: string;
    if (item.id === null) {
      lastEvidence += 1;
      id = `E${lastEvidence}`;
    } else if (typeof item.id === "string" && storedEvidence.has(item.id) && !seenIds.has(item.id)) {
      id = item.id;
    } else {
      return { ok: false, errors: { form: "The form names evidence this parcel does not have. Reload the page and try again." } };
    }
    seenIds.add(id);
    keyToId.set(item.key, id);
    const description = take(`${path}.description`, parseLongText(item.description, { required: true }));
    const source = take(`${path}.source`, parseLongText(item.source, { required: true }));
    const asOf = take(`${path}.asOf`, parseDate(item.asOf));
    if (description != null && source != null && asOf !== undefined) {
      // A kept item keeps the document a land report linked it to (ticket 43);
      // the form never changes or adds a link.
      const stored = item.id === null ? undefined : current.evidence.find((e) => e.id === id);
      const link =
        stored?.documentId !== undefined && stored.documentVersion !== undefined
          ? { documentId: stored.documentId, documentVersion: stored.documentVersion }
          : {};
      evidence.push({ id, description, source, asOf, synthetic: true, ...link });
    }
  }

  // The climate screening is edited on its own tab, so its citations stay (ticket 45).
  for (const { id } of current.evidence) {
    if (seenIds.has(id)) continue;
    const conditions = screeningCitationsOf(current, id);
    if (conditions.length > 0) {
      errors.evidence ??= `Evidence ${id} cannot be removed: the climate screening still cites it (${conditions.join(", ")}). Remove the citation on the Climate screening tab first.`;
    }
  }

  const citations = (raw: unknown, path: string): string[] | undefined => {
    if (!Array.isArray(raw) || raw.some((key) => typeof key !== "string")) {
      errors[path] ??= "Choose the evidence from the list.";
      return undefined;
    }
    const keys = raw as string[];
    if (new Set(keys).size !== keys.length) {
      errors[path] ??= "Cite each evidence item at most once.";
      return undefined;
    }
    const ids: string[] = [];
    for (const key of keys) {
      const id = keyToId.get(key);
      if (id === undefined) {
        errors[path] ??= storedEvidence.has(key)
          ? `Cites evidence ${key}, which is being removed. Remove the citation, or keep the evidence item.`
          : "Cites evidence that is not in the list. Choose the evidence again.";
        return undefined;
      }
      ids.push(id);
    }
    return ids;
  };

  // --- Options ---------------------------------------------------------------
  const rawOptions: unknown[] = input.options;
  if (rawOptions.length === 0) errors.options = "Keep at least one option: a parcel needs one to be assessed.";
  if (rawOptions.length > OPTIONS_MAX) errors.options = `Keep at most ${OPTIONS_MAX} options on a parcel.`;
  const storedOptions = new Map(current.options.map((o) => [o.id, o]));
  const takenOptionIds = new Set<string>([
    ...storedOptions.keys(),
    ...rawOptions.map((o) => (isRecord(o) && typeof o.id === "string" ? o.id : "")).filter(Boolean),
  ]);
  const optionKeys = new Set<string>();
  const seenOptionIds = new Set<string>();
  const options: LandOption[] = [];
  for (const [i, item] of rawOptions.entries()) {
    const path = `options.${i}`;
    if (!isRecord(item) || !hasOnlyKeys(item, OPTION_FORM_KEYS) || typeof item.key !== "string" || !FORM_KEY.test(item.key)) {
      return { ok: false, errors: { form: RELOAD } };
    }
    if (optionKeys.has(item.key)) return { ok: false, errors: { form: RELOAD } };
    optionKeys.add(item.key);
    const stored = typeof item.id === "string" ? storedOptions.get(item.id) : undefined;
    if (item.id !== null && (stored === undefined || seenOptionIds.has(stored.id))) {
      return { ok: false, errors: { form: "The form names an option this parcel does not have. Reload the page and try again." } };
    }

    const pathway = (PATHWAYS as readonly unknown[]).includes(item.pathway) ? (item.pathway as Pathway) : undefined;
    if (pathway === undefined) errors[`${path}.pathway`] ??= "Choose a pathway from the list.";
    let id: string | undefined = stored?.id;
    if (id === undefined && pathway !== undefined) {
      id = newOptionId(current.id, pathway, takenOptionIds);
      takenOptionIds.add(id);
    }
    if (id !== undefined) seenOptionIds.add(id);

    const capitalCostMyr = take(
      `${path}.capitalCostMyr`,
      typeof item.capitalCostMyr !== "string"
        ? { ok: false, error: "Enter a value." }
        : item.capitalCostMyr.trim().startsWith("-")
          ? { ok: false, error: "A capital cost cannot be negative. Leave it blank if it is not recorded." }
          : parseAmount(item.capitalCostMyr, { required: false, max: AMOUNT_MAX_MYR, places: AMOUNT_DECIMALS, positive: false, unit: "ringgit" }),
    );
    const annualNetCostMyr = take(`${path}.annualNetCostMyr`, parseSignedAmount(item.annualNetCostMyr));
    const fundingStatus = (FUNDING_STATUSES as readonly unknown[]).includes(item.fundingStatus)
      ? (item.fundingStatus as FundingStatus)
      : undefined;
    if (fundingStatus === undefined) errors[`${path}.fundingStatus`] ??= "Choose a funding status from the list.";
    const leadAgency = take(`${path}.leadAgency`, parseLongText(item.leadAgency, { required: false }));
    const nextAction = take(`${path}.nextAction`, parseLongText(item.nextAction, { required: true }));
    const reviewDate = take(`${path}.reviewDate`, parseDate(item.reviewDate));
    const lists = Object.fromEntries(OPTION_LIST_FIELDS.map((field) => [field, take(`${path}.${field}`, parseList(item[field]))])) as Record<
      OptionListField,
      string[] | undefined
    >;

    // Checks: one per fixed criterion, by position.
    const criteria: readonly string[] = stored ? stored.checks.map((c) => c.criterion) : GATE1_CRITERIA;
    const rawChecks = item.checks;
    if (!Array.isArray(rawChecks) || rawChecks.length !== criteria.length) return { ok: false, errors: { form: RELOAD } };
    const checks: Check[] = [];
    for (const [j, raw] of rawChecks.entries()) {
      const checkPath = `${path}.checks.${j}`;
      if (!isRecord(raw) || !hasOnlyKeys(raw, CHECK_FORM_KEYS)) return { ok: false, errors: { form: RELOAD } };
      const status = (CHECK_STATUSES as readonly unknown[]).includes(raw.status) ? (raw.status as CheckStatus) : undefined;
      if (status === undefined) errors[`${checkPath}.status`] ??= "Choose a status from the list.";
      const reason = take(`${checkPath}.reason`, parseLongText(raw.reason, { required: status === "fail" || status === "not_applicable" }));
      if (reason === undefined && (status === "fail" || status === "not_applicable") && errors[`${checkPath}.reason`] === "Enter a value.") {
        errors[`${checkPath}.reason`] = `Explain why this check is "${CHECK_STATUS_LABELS[status]}".`;
      }
      const evidenceIds = citations(raw.evidence, `${checkPath}.evidence`);
      if (status !== undefined && reason !== undefined && evidenceIds !== undefined) {
        checks.push({ criterion: criteria[j]!, status, reason: reason ?? "", evidenceIds });
      }
    }

    // Ratings: all five dimensions, blank for unknown.
    const rawRatings = item.ratings;
    if (!isRecord(rawRatings) || !hasOnlyKeys(rawRatings, DIMENSIONS)) return { ok: false, errors: { form: RELOAD } };
    const ratings: Partial<Record<Dimension, Rating>> = {};
    for (const dimension of DIMENSIONS) {
      const ratingPath = `${path}.ratings.${dimension}`;
      const raw = rawRatings[dimension];
      if (!isRecord(raw) || !hasOnlyKeys(raw, RATING_FORM_KEYS)) return { ok: false, errors: { form: RELOAD } };
      let value: Rating["value"] | undefined;
      if (typeof raw.value === "string" && raw.value.trim() === "") value = null;
      else if (typeof raw.value === "string" && /^[0-5]$/.test(raw.value.trim())) value = Number(raw.value.trim()) as Rating["value"];
      else errors[`${ratingPath}.value`] ??= "Choose a whole number from 0 to 5, or Unknown.";
      const reason = take(`${ratingPath}.reason`, parseLongText(raw.reason, { required: false }));
      const evidenceIds = citations(raw.evidence, `${ratingPath}.evidence`);
      if (value !== undefined && reason !== undefined && evidenceIds !== undefined) {
        ratings[dimension] = { value, reason: reason ?? "", evidenceIds };
      }
    }

    // Likely emissions: all four sources, blank for not assessed (ticket 46).
    const rawEmissions = item.emissions;
    if (!isRecord(rawEmissions) || !hasOnlyKeys(rawEmissions, EMISSION_SOURCES)) return { ok: false, errors: { form: RELOAD } };
    const emissions: Partial<Record<EmissionSource, EmissionEstimate>> = {};
    for (const source of EMISSION_SOURCES) {
      const emissionPath = `${path}.emissions.${source}`;
      const raw = rawEmissions[source];
      if (!isRecord(raw) || !hasOnlyKeys(raw, EMISSION_FORM_KEYS)) return { ok: false, errors: { form: RELOAD } };
      const tonnesCo2e = take(`${emissionPath}.tonnes`, parseTonnes(raw.tonnes));
      const reason = take(`${emissionPath}.reason`, parseLongText(raw.reason, { required: false }));
      const evidenceIds = citations(raw.evidence, `${emissionPath}.evidence`);
      if (tonnesCo2e === undefined || reason === undefined || evidenceIds === undefined) continue;
      if (tonnesCo2e !== null && evidenceIds.length === 0) {
        errors[`${emissionPath}.evidence`] ??= "Cite at least one evidence item for this estimate.";
      }
      if (reason === null) {
        if (tonnesCo2e !== null) errors[`${emissionPath}.reason`] ??= "Give a reason for this estimate: how it was worked out.";
        else if (evidenceIds.length > 0) errors[`${emissionPath}.reason`] ??= "Give a reason, or cite no evidence.";
        continue;
      }
      emissions[source] = { tonnesCo2e, reason, evidenceIds };
    }
    const resilienceBenefits = take(`${path}.resilienceBenefits`, parseList(item.resilienceBenefits));

    // Green or interim use: blank for no label (ticket 47).
    const greenUse = item.greenUse === "" ? null : isGreenUse(item.greenUse) ? item.greenUse : undefined;
    if (greenUse === undefined) errors[`${path}.greenUse`] ??= `Choose a use from the list, or ${NO_GREEN_USE}.`;
    if (greenUse && pathway !== undefined && !pathwayTakesGreenUse(pathway)) {
      errors[`${path}.greenUse`] ??= `A ${PATHWAY_LABELS[pathway]} option cannot carry a green or interim use, because a buyer's use is not controlled. Choose ${NO_GREEN_USE}, or another pathway.`;
    }
    if (greenUse && greenUseNeedsReviewDate(greenUse) && reviewDate === null) {
      errors[`${path}.reviewDate`] ??= "Enter a review date: a temporary community use needs one, so that it is looked at again.";
    }

    if (
      id !== undefined &&
      pathway !== undefined &&
      capitalCostMyr !== undefined &&
      annualNetCostMyr !== undefined &&
      fundingStatus !== undefined &&
      leadAgency !== undefined &&
      nextAction != null &&
      reviewDate !== undefined &&
      OPTION_LIST_FIELDS.every((field) => lists[field] !== undefined) &&
      checks.length === criteria.length &&
      DIMENSIONS.every((d) => ratings[d] !== undefined) &&
      resilienceBenefits !== undefined &&
      greenUse !== undefined
    ) {
      options.push({
        id,
        pathway,
        checks,
        ratings: ratings as Record<Dimension, Rating>,
        capitalCostMyr,
        annualNetCostMyr,
        fundingStatus,
        risks: lists.risks!,
        nonMonetisedImpacts: lists.nonMonetisedImpacts!,
        leadAgency,
        consultedAgencies: lists.consultedAgencies!,
        requiredApprovals: lists.requiredApprovals!,
        nextAction,
        reviewDate,
        // All absent, not empty, when nothing is recorded, as in data/parcels.json.
        ...(Object.keys(emissions).length === 0 ? {} : { emissions }),
        ...(resilienceBenefits.length === 0 ? {} : { resilienceBenefits }),
        ...(greenUse === null ? {} : { greenUse }),
      });
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { evidence, options, version: version! } };
}

// ---------------------------------------------------------------------------
// 5. The history line for any change (ticket 38)
// ---------------------------------------------------------------------------

/** How many changes the history line names before "and N more". */
export const SUMMARY_CHANGES_MAX = 8;

const UNKNOWN = "Unknown";

function showAmount(value: number | null): string {
  if (value === null) return NOT_RECORDED;
  const abs = Math.abs(value).toLocaleString("en-GB", { maximumFractionDigits: AMOUNT_DECIMALS });
  return `${value < 0 ? "-" : ""}RM ${abs}`;
}

function showRating(value: Rating["value"]): string {
  return value === null ? UNKNOWN : String(value);
}

function evidenceChanges(before: readonly Evidence[], after: readonly Evidence[]): string[] {
  const lines: string[] = [];
  const old = new Map(before.map((e) => [e.id, e]));
  const now = new Set(after.map((e) => e.id));
  for (const e of before) if (!now.has(e.id)) lines.push(`Evidence ${e.id} removed`);
  for (const e of after) {
    const was = old.get(e.id);
    if (!was) {
      lines.push(`Evidence ${e.id} added`);
      continue;
    }
    const text = [was.description !== e.description && "description", was.source !== e.source && "source"].filter(Boolean);
    const parts = text.length > 0 ? [`${text.join(" and ")} changed`] : [];
    if (was.asOf !== e.asOf) {
      const show = (d: string | null) => (d === null ? NOT_RECORDED : formatDate(d));
      parts.push(`as of ${show(was.asOf)} → ${show(e.asOf)}`);
    }
    if (parts.length > 0) lines.push(`Evidence ${e.id}: ${parts.join(", ")}`);
  }
  return lines;
}

function checkChange(criterion: string, was: Check, now: Check): string | null {
  if (was.status !== now.status) return `${criterion}: ${CHECK_STATUS_LABELS[was.status]} → ${CHECK_STATUS_LABELS[now.status]}`;
  const parts = [was.reason !== now.reason && "reason", !same(was.evidenceIds, now.evidenceIds) && "evidence"].filter(Boolean);
  return parts.length > 0 ? `${criterion}: ${parts.join(" and ")} changed` : null;
}

function ratingChange(dimension: Dimension, was: Rating, now: Rating): string | null {
  const name = `${DIMENSION_LABELS[dimension]} rating`;
  if (was.value !== now.value) return `${name}: ${showRating(was.value)} → ${showRating(now.value)}`;
  const parts = [was.reason !== now.reason && "reason", !same(was.evidenceIds, now.evidenceIds) && "evidence"].filter(Boolean);
  return parts.length > 0 ? `${name}: ${parts.join(" and ")} changed` : null;
}

function optionChanges(was: LandOption, now: LandOption): string[] {
  const lines: string[] = [];
  if (was.pathway !== now.pathway) lines.push(`Pathway: ${PATHWAY_LABELS[was.pathway]} → ${PATHWAY_LABELS[now.pathway]}`);
  lines.push(...describeGreenUseChange(was, now));
  now.checks.forEach((check, i) => {
    const before = was.checks[i];
    const line = before ? checkChange(check.criterion, before, check) : `${check.criterion} added`;
    if (line) lines.push(line);
  });
  for (const dimension of DIMENSIONS) {
    const line = ratingChange(dimension, was.ratings[dimension], now.ratings[dimension]);
    if (line) lines.push(line);
  }
  if (was.capitalCostMyr !== now.capitalCostMyr) {
    lines.push(`Capital cost: ${showAmount(was.capitalCostMyr)} → ${showAmount(now.capitalCostMyr)}`);
  }
  if (was.annualNetCostMyr !== now.annualNetCostMyr) {
    lines.push(`Annual net cost: ${showAmount(was.annualNetCostMyr)} → ${showAmount(now.annualNetCostMyr)}`);
  }
  if (was.fundingStatus !== now.fundingStatus) {
    lines.push(`Funding: ${FUNDING_LABELS[was.fundingStatus]} → ${FUNDING_LABELS[now.fundingStatus]}`);
  }
  if (was.leadAgency !== now.leadAgency) lines.push(`Lead agency: ${was.leadAgency ?? NOT_RECORDED} → ${now.leadAgency ?? NOT_RECORDED}`);
  if (was.nextAction !== now.nextAction) lines.push("Next action changed");
  if (was.reviewDate !== now.reviewDate) {
    const show = (d: string | null) => (d === null ? NOT_RECORDED : formatDate(d));
    lines.push(`Review date: ${show(was.reviewDate)} → ${show(now.reviewDate)}`);
  }
  for (const field of OPTION_LIST_FIELDS) {
    if (!same(was[field], now[field])) lines.push(`${OPTION_FIELD_LABELS[field]} changed`);
  }
  lines.push(...describeCarbonChanges(was, now));
  return lines;
}

/**
 * Every change from `before` to `after`, one line each, in words: facts
 * first, then evidence, the climate screening, then options (removed, added, then each kept option's
 * changes, prefixed with its ID). Empty when nothing changed.
 */
export function describeParcelChanges(before: Parcel, after: Parcel): string[] {
  const lines = [...describeFactChanges(before, after), ...evidenceChanges(before.evidence, after.evidence), ...describeScreeningChanges(before, after)];
  const old = new Map(before.options.map((o) => [o.id, o]));
  const now = new Set(after.options.map((o) => o.id));
  for (const o of before.options) if (!now.has(o.id)) lines.push(`Option ${o.id} removed`);
  for (const o of after.options) {
    const was = old.get(o.id);
    if (!was) lines.push(`Option ${o.id} added (${PATHWAY_LABELS[o.pathway]})`);
    else lines.push(...optionChanges(was, o).map((line) => `Option ${o.id}: ${line}`));
  }
  if (lines.length === 0 && !same(before.options.map((o) => o.id), after.options.map((o) => o.id))) lines.push("Options reordered");
  if (lines.length === 0 && !same(before.evidence.map((e) => e.id), after.evidence.map((e) => e.id))) lines.push("Evidence reordered");
  return lines;
}

/** The change log's summary for a change: its lines, cut after SUMMARY_CHANGES_MAX, or `fallback` when nothing changed. */
export function changeSummary(before: Parcel, after: Parcel, fallback: string): string {
  const lines = describeParcelChanges(before, after);
  if (lines.length === 0) return fallback;
  const shown = lines.slice(0, SUMMARY_CHANGES_MAX).join("; ");
  const more = lines.length - SUMMARY_CHANGES_MAX;
  return more > 0 ? `${shown}; and ${more} more` : shown;
}

// ---------------------------------------------------------------------------
// 6. The outcome preview (ticket 38)
// ---------------------------------------------------------------------------

/** One option's outcome, in words. */
export interface OptionOutcome {
  /** "Eligible", "Restricted" or "Verification required". */
  gate1: string;
  /** "Score 72 (Moderate)", "Incomplete: 2 ratings unknown" or "Not scored: blocked at Gate 1". */
  gate2: string;
}

export interface OptionOutcomeRow {
  optionId: string;
  /** The pathway, as the draft (or, for a removed option, the stored parcel) has it. */
  pathway: string;
  /** Null for an option the draft adds. */
  before: OptionOutcome | null;
  /** Null for an option the draft removes. */
  after: OptionOutcome | null;
  /** What changed, in words; empty when nothing did. */
  changes: string[];
}

export interface OutcomeComparison {
  /** The parcel's outcome: "Repurpose", or "Further review (Missing evidence)". */
  parcel: { before: string; after: string };
  /** What changed for the parcel, in words. */
  parcelChanges: string[];
  options: OptionOutcomeRow[];
  /** Whether anything at all changed. */
  changed: boolean;
}

function gate2Text(g: Gate2Result): string {
  switch (g.status) {
    case "complete":
      return `Score ${g.score} (${BAND_LABELS[g.band]})`;
    case "incomplete":
      return `Incomplete: ${g.missing.length} ${g.missing.length === 1 ? "rating" : "ratings"} unknown`;
    default:
      return "Not scored: blocked at Gate 1";
  }
}

function optionOutcome(a: OptionAssessment): OptionOutcome {
  return { gate1: GATE1_STATUS_LABELS[a.gate1.status], gate2: gate2Text(a.gate2) };
}

function parcelOutcome(r: ParcelRecommendation): string {
  const label = OUTCOME_LABELS[r.outcome];
  return r.flags.length === 0 ? label : `${label} (${r.flags.map((f) => RISK_KIND_LABELS[f]).join(", ")})`;
}

function suggestionText(r: ParcelRecommendation): string {
  return r.suggestedOptionIds.length === 0 ? "none" : r.suggestedOptionIds.join(" and ");
}

/**
 * How the draft's outcome differs from the stored one (ticket 38). Takes two
 * `recommendParcel` results, so the engine stays the only place outcomes are
 * worked out (D13), and says every change in words, never by colour alone.
 */
export function compareOutcomes(before: ParcelRecommendation, after: ParcelRecommendation): OutcomeComparison {
  const parcel = { before: parcelOutcome(before), after: parcelOutcome(after) };
  const parcelChanges: string[] = [];
  if (parcel.before !== parcel.after) parcelChanges.push(`Outcome: ${parcel.before} → ${parcel.after}`);
  if (!same(before.suggestedOptionIds, after.suggestedOptionIds)) {
    parcelChanges.push(`Suggested option: ${suggestionText(before)} → ${suggestionText(after)}`);
  }

  const old = new Map(before.assessments.map((a) => [a.optionId, a]));
  const now = new Set(after.assessments.map((a) => a.optionId));
  const rows: OptionOutcomeRow[] = after.assessments.map((a) => {
    const was = old.get(a.optionId);
    const next = optionOutcome(a);
    if (!was) return { optionId: a.optionId, pathway: PATHWAY_LABELS[a.pathway], before: null, after: next, changes: ["Added"] };
    const prev = optionOutcome(was);
    const changes: string[] = [];
    if (was.pathway !== a.pathway) changes.push(`Pathway: ${PATHWAY_LABELS[was.pathway]} → ${PATHWAY_LABELS[a.pathway]}`);
    if (prev.gate1 !== next.gate1) changes.push(`Gate 1: ${prev.gate1} → ${next.gate1}`);
    if (prev.gate2 !== next.gate2) changes.push(`Gate 2: ${prev.gate2} → ${next.gate2}`);
    return { optionId: a.optionId, pathway: PATHWAY_LABELS[a.pathway], before: prev, after: next, changes };
  });
  for (const a of before.assessments) {
    if (!now.has(a.optionId)) {
      rows.push({ optionId: a.optionId, pathway: PATHWAY_LABELS[a.pathway], before: optionOutcome(a), after: null, changes: ["Removed"] });
    }
  }
  return { parcel, parcelChanges, options: rows, changed: parcelChanges.length > 0 || rows.some((r) => r.changes.length > 0) };
}

// ---------------------------------------------------------------------------
// 5. Adding a parcel (ticket 39)
// ---------------------------------------------------------------------------

/** The Add parcel form: a state, then the Facts form's fields. */
export interface NewParcelForm extends FactsForm {
  state: string;
}

export type NewParcelErrors = Partial<Record<FactsFormField | "state" | "location" | "form", string>>;

export interface NewParcelInput {
  state: string;
  facts: ParcelFacts;
}

export type NewParcelResult = { ok: true; data: NewParcelInput } | { ok: false; errors: NewParcelErrors };

/** The Add form's starting values: no state chosen, every fact blank. */
export function emptyNewParcelForm(): NewParcelForm {
  return {
    state: "",
    district: "",
    ministry: "",
    areaHa: "",
    utilisation: "",
    titleStatus: "",
    landRecordRef: "",
    annualHoldingCostMyr: "",
    indicativeValueMyr: "",
    lat: "",
    lng: "",
  };
}

/**
 * Turns the untrusted Add parcel form into a state and typed facts, or one
 * message per field. The facts follow the Facts form's rules exactly
 * (validateFactsEdit), with the location inside the chosen state.
 */
export function validateNewParcelForm(input: unknown): NewParcelResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, errors: { form: "The form could not be read. Reload the page and try again." } };
  }
  const { state: rawState, ...rest } = input as Record<string, unknown>;
  if ("version" in rest) {
    return { ok: false, errors: { form: "The form sent a field it should not. Reload the page and try again." } };
  }
  const stateText = typeof rawState === "string" ? rawState.trim() : "";
  const state = isStateName(stateText) ? stateText : null;
  const errors: NewParcelErrors = {};
  if (state === null) errors.state = "Choose a state from the list.";

  // The facts follow the Facts form's rules (version 0 stands in for the
  // version a new parcel does not have yet). Without a state, every fact is
  // checked except whether the point is inside it.
  const facts = validateFactsEdit({ ...rest, version: 0 }, state ?? "");
  if (!facts.ok) {
    for (const [field, message] of Object.entries(facts.errors)) {
      if (field === "version") continue;
      if (field === "location" && state === null && message?.startsWith("This point is outside")) continue;
      errors[field as keyof NewParcelErrors] = message;
    }
  }
  if (!facts.ok || state === null) {
    if (Object.keys(errors).length === 0) errors.form = "The form could not be read. Reload the page and try again.";
    return { ok: false, errors };
  }
  return { ok: true, data: { state, facts: facts.data.facts } };
}

/** The highest number a generated parcel ID may have: three digits. */
export const PARCEL_NUMBER_MAX = 999;

/**
 * The next free parcel ID for a state: `DL-<state code>-<nnn>`, one more than
 * the highest number already used in that state (not the count, so a gap is
 * never filled and an ID is never reused). Null for an unknown state, or when
 * the state has used every number up to PARCEL_NUMBER_MAX.
 */
export function nextParcelId(state: string, takenIds: Iterable<string>): string | null {
  const code = stateInfo(state)?.code;
  if (code === undefined) return null;
  const pattern = new RegExp(`^DL-${code}-(\\d{3})$`);
  let max = 0;
  for (const id of takenIds) {
    const match = pattern.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  if (max >= PARCEL_NUMBER_MAX) return null;
  return `DL-${code}-${String(max + 1).padStart(3, "0")}`;
}

/**
 * A new parcel, ready to edit: its facts, no evidence, and one `retain`
 * option with the six Gate 1 checks unknown and every rating unknown. It is
 * synthetic like every parcel, never an estimated lot.
 */
export function newParcel(id: string, state: string, facts: ParcelFacts): Parcel {
  const option: LandOption = {
    id: newOptionId(id, "retain", new Set()),
    pathway: "retain",
    checks: GATE1_CRITERIA.map((criterion): Check => ({ criterion, status: "unknown", reason: "", evidenceIds: [] })),
    ratings: Object.fromEntries(DIMENSIONS.map((d): [Dimension, Rating] => [d, { value: null, reason: "", evidenceIds: [] }])) as Record<
      Dimension,
      Rating
    >,
    capitalCostMyr: null,
    annualNetCostMyr: null,
    fundingStatus: "unconfirmed",
    risks: [],
    nonMonetisedImpacts: [],
    leadAgency: null,
    consultedAgencies: [],
    requiredApprovals: [],
    nextAction: NEW_OPTION_NEXT_ACTION,
    reviewDate: null,
  };
  return { id, state, ...pickFacts(facts), evidence: [], options: [option] };
}
