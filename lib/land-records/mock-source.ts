import { isLandRecordRef } from "./reference";
import type { LandRecord, LandRecordResult, LandRecordSource } from "./source";

// The mock MyLAND source (ticket 44; ARCHITECTURE.md §10.10, D30): invented
// records, already checked by validateLandRecords(), answered from memory. It
// makes no network request and changes nothing. Pure.

export class MockLandRecordSource implements LandRecordSource {
  private readonly byReference: ReadonlyMap<string, LandRecord>;

  constructor(records: readonly LandRecord[]) {
    this.byReference = new Map(records.map((record) => [record.reference, record]));
  }

  async getByReference(ref: string): Promise<LandRecordResult> {
    if (!isLandRecordRef(ref)) return { status: "not_found" };
    const record = this.byReference.get(ref);
    return record ? { status: "found", record } : { status: "not_found" };
  }
}
