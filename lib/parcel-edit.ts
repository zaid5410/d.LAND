import { isMinistryCode } from "./config/ministries";
import { isInsideState } from "./geo/outline";
import type { Parcel, Utilisation } from "./types";
import { MALAYSIA_BOUNDS, UTILISATIONS, validateParcels } from "./validation";

// Editing a parcel's facts in the app (ticket 37; ARCHITECTURE.md §9.4, §10.7, D27).
//
// Layer 1 (data): pure, with no React, Next.js or database, so lib/db/ can run
// the same rules inside its transaction as the form shows. Three steps:
//
// 1. validateFactsEdit(input, state) turns untrusted form input (text, as the
//    browser sends it) into typed facts, or one message per field.
// 2. validateParcelEdit(current, draft) checks the whole edited parcel: every
//    rule in validateParcels(), and the edit rules: the ID, state, estimate
//    marker, evidence and options are unchanged (ticket 38 edits options),
//    and an estimated lot's facts are unchanged (D25).
// 3. describeFactChanges(before, after) writes the history line.

/** The facts the Facts form edits, in form order. State is shown but fixed: the parcel ID carries its code. */
export const FACT_FIELDS = [
  "district",
  "ministry",
  "areaHa",
  "utilisation",
  "titleStatus",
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
const COORDINATE_DECIMALS = 1;

/** Shown when a save would change nothing. */
export const NOTHING_CHANGED = "Nothing to save: no fact was changed.";
/** Shown when the database could not be reached or failed. */
export const EDIT_FAILED = "The change could not be saved, and nothing was changed. Try again in a moment.";
/** Shown when the parcel was removed (by a re-seed) while the page was open. */
export const PARCEL_GONE = "This parcel no longer exists. Go back to the land register to see the current list.";

/** The kinds of entry in a parcel's history, as the page names them. */
export type ChangeEventName = "update" | "undo" | "revert";
export const CHANGE_EVENT_LABELS: Readonly<Record<ChangeEventName, string>> = {
  update: "Edit",
  undo: "Undo",
  revert: "Revert to original",
};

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
  };
}

/** Whether two parcels have the same facts. */
export function sameFacts(a: ParcelFacts, b: ParcelFacts): boolean {
  return same(pickFacts(a), pickFacts(b));
}

export type ParcelEditResult = { ok: true; data: Parcel } | { ok: false; errors: string[] };

/**
 * Checks a whole edited parcel against the stored one before it is written
 * (§9.4, D27). `draft` is untrusted: it is a form's facts on top of the
 * stored parcel, or a snapshot from the change log or `parcel_originals`.
 * The rules, besides everything validateParcels() checks:
 * - the ID, state and estimate marker never change;
 * - evidence and options do not change in this ticket (ticket 38 edits them);
 * - an estimated lot's facts do not change (D25);
 * - a location is rounded to one decimal place and inside the parcel's state.
 */
export function validateParcelEdit(current: Parcel, draft: unknown): ParcelEditResult {
  const result = validateParcels([draft]);
  if (!result.ok) {
    return {
      ok: false,
      errors: result.issues
        .filter((issue) => issue.severity === "error")
        .map((issue) => `${issue.path.replace(/^parcels\[0\]\.?/, "") || "parcel"}: ${issue.message}`),
    };
  }
  const parcel = result.data[0]!;
  const errors: string[] = [];
  if (parcel.id !== current.id) errors.push("The parcel ID cannot change.");
  if (parcel.state !== current.state) errors.push("The state cannot change: the parcel ID carries its code.");
  if (parcel.estimateOf !== current.estimateOf) errors.push("Whether a parcel is an estimated lot cannot change.");
  if (!same(parcel.evidence, current.evidence)) errors.push("Evidence cannot be changed here.");
  if (!same(parcel.options, current.options)) errors.push("Options, checks and ratings cannot be changed here.");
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
  return errors.length > 0 ? { ok: false, errors } : { ok: true, data: parcel };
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

/** The change log's summary for a change: its fact lines, or a fallback when the facts did not change. */
export function changeSummary(before: ParcelFacts, after: ParcelFacts, fallback: string): string {
  const lines = describeFactChanges(before, after);
  return lines.length > 0 ? lines.join("; ") : fallback;
}
