import { isStateName, stateInfo } from "../config/geography";
import { isIsoDate } from "../validation";
import { isLandRecordRef, landRecordRefCode } from "./reference";
import type { LandRecord } from "./source";

// Checks the mock land record file, data/mock-land-records.json (ticket 44;
// ARCHITECTURE.md §10.10, D30), as validateParcels() checks the parcel data.
// It is checked when the app starts (instrumentation.ts), so a broken file
// stops the app instead of showing wrong records. Pure.

/** Longest text in a record, in characters. */
export const RECORD_TEXT_MAX = 200;
/** Longest note at the top of the file, in characters. */
const NOTE_MAX = 1000;
/** Most encumbrances on one record. */
export const ENCUMBRANCES_MAX = 10;

const FILE_KEYS = ["note", "records"] as const;
const RECORD_KEYS = [
  "reference",
  "state",
  "district",
  "areaHa",
  "titleStatus",
  "landUse",
  "encumbrances",
  "recordDate",
  "synthetic",
] as const satisfies readonly (keyof LandRecord)[];

// C0 and C1 control characters, including line breaks.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export type LandRecordsResult = { ok: true; records: LandRecord[] } | { ok: false; errors: string[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], path: string, errors: string[]): void {
  for (const key of keys) if (!Object.hasOwn(value, key)) errors.push(`${path}.${key}: is required`);
  for (const key of Object.keys(value)) if (!keys.includes(key)) errors.push(`${path}.${key}: is not a known field`);
}

function text(value: unknown, path: string, errors: string[], max = RECORD_TEXT_MAX): void {
  if (typeof value !== "string" || value.trim() === "") errors.push(`${path}: must be text that is not blank`);
  else if (CONTROL.test(value)) errors.push(`${path}: must not hold control characters`);
  else if ([...value].length > max) errors.push(`${path}: must be at most ${max} characters`);
}

/**
 * Checks the whole file: `{ note, records: [...] }`, every record with exactly
 * the LandRecord fields, a well-formed reference whose code is its state's,
 * no reference twice, an area above 0, a real record date and `synthetic:
 * true`. Returns the records, or every problem found.
 */
export function validateLandRecords(data: unknown): LandRecordsResult {
  const errors: string[] = [];
  if (!isObject(data)) return { ok: false, errors: ["file: must be an object with note and records"] };
  exactKeys(data, FILE_KEYS, "file", errors);
  text(data.note, "file.note", errors, NOTE_MAX);
  if (!Array.isArray(data.records)) {
    errors.push("file.records: must be an array");
    return { ok: false, errors };
  }
  const seen = new Set<string>();
  data.records.forEach((item: unknown, i) => {
    const path = `records[${i}]`;
    if (!isObject(item)) {
      errors.push(`${path}: must be an object`);
      return;
    }
    exactKeys(item, RECORD_KEYS, path, errors);
    const { reference, state, areaHa, encumbrances, recordDate, synthetic } = item;
    if (!isLandRecordRef(reference)) {
      errors.push(`${path}.reference: must have the form MOCK-<state code>-<five digits>`);
    } else {
      if (seen.has(reference)) errors.push(`${path}.reference: ${reference} appears more than once`);
      seen.add(reference);
      if (typeof state === "string" && isStateName(state) && stateInfo(state)?.code !== landRecordRefCode(reference)) {
        errors.push(`${path}.state: ${state} does not match the state code in ${reference}`);
      }
    }
    if (typeof state !== "string" || !isStateName(state)) errors.push(`${path}.state: must be one of the 16 states and federal territories`);
    text(item.district, `${path}.district`, errors);
    if (typeof areaHa !== "number" || !Number.isFinite(areaHa) || areaHa <= 0) errors.push(`${path}.areaHa: must be a number above 0`);
    text(item.titleStatus, `${path}.titleStatus`, errors);
    text(item.landUse, `${path}.landUse`, errors);
    if (!Array.isArray(encumbrances)) {
      errors.push(`${path}.encumbrances: must be an array`);
    } else {
      if (encumbrances.length > ENCUMBRANCES_MAX) errors.push(`${path}.encumbrances: must hold at most ${ENCUMBRANCES_MAX} items`);
      encumbrances.forEach((e: unknown, j) => text(e, `${path}.encumbrances[${j}]`, errors));
    }
    if (!isIsoDate(recordDate)) errors.push(`${path}.recordDate: must be a real date written YYYY-MM-DD`);
    if (synthetic !== true) errors.push(`${path}.synthetic: must be true: every record is invented`);
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, records: data.records as LandRecord[] };
}
