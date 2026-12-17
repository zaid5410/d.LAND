import { formatDate, formatHectares, NOT_RECORDED } from "../format";
import type { Parcel } from "../types";
import type { LandRecordResult } from "./source";

// The Land record (mock MyLAND) panel on the assessment page, as data
// (ticket 44; ARCHITECTURE.md §10.10, D30). Pure: the page fetches the record
// on the server and passes it here with the parcel.
//
// The record is shown BESIDE the parcel's facts and never copied into them.
// Each difference is named in words, so it is not shown by colour alone.

/** One compared fact: the parcel's value, the record's, and whether they differ. */
export interface LandRecordRow {
  label: string;
  parcel: string;
  record: string;
  differs: boolean;
}

/** A fact the record has and the parcel does not: shown, with nothing to compare. */
export interface LandRecordDetail {
  label: string;
  value: string;
}

export type LandRecordView =
  /** The parcel has no reference. */
  | { kind: "none" }
  /** An estimated lot (D25): a share of a learning figure, not a lot. */
  | { kind: "estimated" }
  | { kind: "not_found"; reference: string }
  | { kind: "unavailable"; reference: string }
  | {
      kind: "found";
      reference: string;
      rows: LandRecordRow[];
      /** Recorded only in the land record. */
      details: LandRecordDetail[];
      /** One sentence per difference, in row order. Empty when all agree. */
      differences: string[];
    };

/** Area is compared at two decimal places, as it is shown. */
function area(value: number): string {
  return formatHectares(value, 2);
}

/** Title status is compared as text, ignoring letter case and spaces at either end. */
function sameText(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase("en-GB") === b.trim().toLocaleLowerCase("en-GB");
}

/**
 * The panel for a parcel and the source's answer. `result` is null when the
 * parcel has no reference (the source is not asked).
 */
export function buildLandRecordView(parcel: Parcel, result: LandRecordResult | null): LandRecordView {
  if (parcel.estimateOf !== undefined) return { kind: "estimated" };
  const reference = parcel.landRecordRef;
  if (reference === undefined || result === null) return { kind: "none" };
  if (result.status === "not_found") return { kind: "not_found", reference };
  if (result.status === "unavailable") return { kind: "unavailable", reference };

  const { record } = result;
  const rows: LandRecordRow[] = [
    { label: "State", parcel: parcel.state, record: record.state, differs: parcel.state !== record.state },
    { label: "District", parcel: parcel.district, record: record.district, differs: !sameText(parcel.district, record.district) },
    { label: "Area", parcel: area(parcel.areaHa), record: area(record.areaHa), differs: area(parcel.areaHa) !== area(record.areaHa) },
    {
      label: "Title status",
      parcel: parcel.titleStatus ?? NOT_RECORDED,
      record: record.titleStatus,
      differs: parcel.titleStatus === null || !sameText(parcel.titleStatus, record.titleStatus),
    },
  ];
  const differences = rows
    .filter((row) => row.differs)
    .map((row) =>
      row.label === "Title status" && parcel.titleStatus === null
        ? `Title status is not recorded here, and is “${row.record}” in the land record.`
        : row.label === "Area"
          ? `Area differs: ${row.parcel} here, ${row.record} in the land record.`
          : `${row.label} differs: “${row.parcel}” here, “${row.record}” in the land record.`,
    );
  const details: LandRecordDetail[] = [
    { label: "Land use", value: record.landUse },
    { label: "Encumbrances", value: record.encumbrances.length === 0 ? "None recorded" : record.encumbrances.join("; ") },
    { label: "Record date", value: formatDate(record.recordDate) },
  ];
  return { kind: "found", reference, rows, details, differences };
}
