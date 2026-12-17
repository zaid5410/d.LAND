// The land record source (ticket 44; ARCHITECTURE.md §10.10, D30).
//
// d.LAND keeps only a reference to a parcel's land record, never the record.
// The assessment page asks a LandRecordSource for the record on each request
// and shows it beside the parcel's own facts. One implementation exists: the
// mock (mock-source.ts), which answers from invented records inside the app.
// A real connection to the MyLAND system would be a new, reviewed
// implementation of this interface, and needs D26 and an access agreement
// first. Pure: no React, Next.js or database.

/** One land record, as a source returns it. Every field is invented in the mock. */
export interface LandRecord {
  /** MOCK-<state code>-<nnnnn>. */
  reference: string;
  state: string;
  district: string;
  areaHa: number;
  titleStatus: string;
  landUse: string;
  /** Charges, caveats, leases and the like. Empty when none is recorded. */
  encumbrances: string[];
  /** When the record was last updated at its source, YYYY-MM-DD. */
  recordDate: string;
  synthetic: true;
}

export type LandRecordResult =
  | { status: "found"; record: LandRecord }
  /** The source holds no record with this reference. */
  | { status: "not_found" }
  /** The source could not be read just now. */
  | { status: "unavailable" };

export interface LandRecordSource {
  /** Read-only: looks one record up by its reference. Never changes anything. */
  getByReference(ref: string): Promise<LandRecordResult>;
}

/** The sources `LAND_RECORD_SOURCE` may choose. Only the mock exists until D26 is decided. */
export type LandRecordSourceName = "mock";

/** The environment variable that chooses the source. */
export const LAND_RECORD_SOURCE_VARIABLE = "LAND_RECORD_SOURCE";

/** Why any value but `mock` stops the app. */
export function landRecordSourceMessage(value: string): string {
  return (
    `${LAND_RECORD_SOURCE_VARIABLE} is ${JSON.stringify(value)}, but "mock" is the only accepted value. ` +
    "A connection to the real MyLAND system waits for decision D26 (real data, hosting and access) " +
    "and an access agreement (ARCHITECTURE.md §10.10, §14). Set it to mock, or leave it unset."
  );
}

/**
 * Which source to use. Unset or blank means the mock; `mock` is the only
 * value accepted. Anything else throws, and instrumentation.ts calls this at
 * start-up, so the app stops before it handles a request.
 */
export function landRecordSourceSetting(env: Readonly<Record<string, string | undefined>>): LandRecordSourceName {
  const raw = env[LAND_RECORD_SOURCE_VARIABLE];
  if (raw === undefined || raw.trim() === "" || raw.trim() === "mock") return "mock";
  throw new Error(landRecordSourceMessage(raw));
}
