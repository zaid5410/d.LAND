import "server-only";
import mockRecords from "../../data/mock-land-records.json";
import { MockLandRecordSource } from "./mock-source";
import { validateLandRecords } from "./records";
import { landRecordSourceSetting, type LandRecordResult, type LandRecordSource } from "./source";

// The land record source the app uses (ticket 44; ARCHITECTURE.md §10.10,
// D30). Server-only: the record is fetched on the server for each request and
// never sent anywhere but the page that shows it.
//
// LAND_RECORD_SOURCE chooses the source, and only the mock exists. The setting
// and the mock file are checked once: at start-up by instrumentation.ts, and
// again here on every use, so nothing can reach a source that is not the mock.

let source: LandRecordSource | null = null;

/** Checks the setting and the mock file, and builds the source. Throws, naming D26 or the file's problems. */
export function landRecordSource(env: Readonly<Record<string, string | undefined>> = process.env): LandRecordSource {
  // Checked on every call: "mock" is the only value this returns, anything else throws.
  landRecordSourceSetting(env);
  if (source) return source;
  const checked = validateLandRecords(mockRecords);
  if (!checked.ok) {
    throw new Error(`data/mock-land-records.json is not valid, so the mock land record source cannot start:\n- ${checked.errors.join("\n- ")}`);
  }
  source = new MockLandRecordSource(checked.records);
  return source;
}

/**
 * Looks one record up. A source that throws or cannot be built (or, later, a
 * real connection that fails) gives `unavailable`, so the rest of the page
 * still loads. The log line leaves the reference out.
 */
export async function lookUpLandRecord(ref: string, from?: LandRecordSource): Promise<LandRecordResult> {
  try {
    // Built inside the try, so a setting or mock file that fails here still gives "unavailable".
    return await (from ?? landRecordSource()).getByReference(ref);
  } catch (error) {
    console.error(`Land record lookup failed: ${error instanceof Error ? error.name : "unknown error"}`);
    return { status: "unavailable" };
  }
}
