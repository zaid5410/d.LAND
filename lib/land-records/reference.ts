import { stateInfo } from "../config/geography";

// The land record reference a parcel stores (ticket 44; ARCHITECTURE.md
// §10.10, D30). Pure, browser-safe: the Facts form, validateParcels() and the
// mock source share these rules.
//
// The form is MOCK-<state code>-<nnnnn>. The MOCK prefix means a reference to
// a real land record cannot be typed in, and the code is the parcel's own
// state, as in its parcel ID. The database checks the form too
// (db/migrations/0014_land_record_ref.sql).

/** The whole form, upper case. */
export const LAND_RECORD_REF_PATTERN = /^MOCK-([A-Z]{3})-(\d{5})$/;

/** An example for hints and messages. */
export const LAND_RECORD_REF_EXAMPLE = "MOCK-SEL-00017";

/** Whether `value` has the reference form (any state code). */
export function isLandRecordRef(value: unknown): value is string {
  return typeof value === "string" && LAND_RECORD_REF_PATTERN.test(value);
}

/** The state code a well-formed reference carries, or null. */
export function landRecordRefCode(ref: string): string | null {
  return LAND_RECORD_REF_PATTERN.exec(ref)?.[1] ?? null;
}

/** Whether a well-formed reference carries this state's code. False for an unknown state. */
export function refMatchesState(ref: string, state: string): boolean {
  const code = stateInfo(state)?.code;
  return code !== undefined && landRecordRefCode(ref) === code;
}

/** The start of a reference in this state, such as "MOCK-SEL-", or null for an unknown state. */
export function landRecordRefPrefix(state: string): string | null {
  const code = stateInfo(state)?.code;
  return code === undefined ? null : `MOCK-${code}-`;
}
