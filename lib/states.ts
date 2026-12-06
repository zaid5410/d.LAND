import { STATE_NAMES, type StateName } from "./config/geography";
import { EMPTY_FILTERS, serialiseFilters } from "./filters";
import type { Parcel, Utilisation } from "./types";

// Idle and underutilised land by state (ticket 25; ARCHITECTURE.md §10.2, D20).
//
// Pure: the same parcels always give the same summary. Every figure comes from
// the parcels passed in, already filtered by the caller (for example by
// ministry). Parcels whose utilisation is `unknown` are neither counted as
// idle or underutilised nor treated as zero: they are counted separately so
// the page can say how many were left out ("Null means unknown", §2).

/** A number of parcels and their total area. */
export interface LandFigure {
  parcels: number;
  /** Total area in hectares. */
  ha: number;
}

/** The figures for one state or federal territory, or for Malaysia. */
export interface IdleFigures {
  idle: LandFigure;
  underutilised: LandFigure;
  /** Idle plus underutilised. */
  combined: LandFigure;
  /** Parcels whose utilisation is unknown. Not in any figure above. */
  unknownParcels: number;
}

export interface StateIdleRow extends IdleFigures {
  state: StateName;
}

export interface IdleByStateSummary {
  /** All 16 states and federal territories in `geography.ts` order, including those with none. */
  rows: StateIdleRow[];
  /** Malaysia: the sum of the rows. */
  total: IdleFigures;
}

/** The parcel fields the summary reads. */
export type IdleParcel = Pick<Parcel, "state" | "areaHa" | "utilisation">;

function zeroFigures(): IdleFigures {
  return {
    idle: { parcels: 0, ha: 0 },
    underutilised: { parcels: 0, ha: 0 },
    combined: { parcels: 0, ha: 0 },
    unknownParcels: 0,
  };
}

function addFigure(into: LandFigure, from: LandFigure): void {
  into.parcels += from.parcels;
  into.ha += from.ha;
}

/**
 * Idle and underutilised parcels and hectares for each of the 16 states and
 * federal territories, in the fixed order of `geography.ts`, with a Malaysia
 * total that is the sum of the rows. Utilised parcels are not counted;
 * parcels with unknown utilisation are counted only in `unknownParcels`.
 *
 * Throws a RangeError for a parcel whose state is not one of the 16: data
 * reaching the screens has already been validated (§9.4), so such a parcel is
 * a bug, and leaving it out would make the total quietly wrong.
 */
export function summariseIdleByState(parcels: readonly IdleParcel[]): IdleByStateSummary {
  const byState = new Map<string, StateIdleRow>(STATE_NAMES.map((state) => [state, { state, ...zeroFigures() }]));

  for (const parcel of parcels) {
    const row = byState.get(parcel.state);
    if (!row) throw new RangeError(`Unknown state "${parcel.state}": not one of the 16 in lib/config/geography.ts`);
    if (parcel.utilisation === "idle" || parcel.utilisation === "underutilised") {
      const figure = row[parcel.utilisation];
      figure.parcels += 1;
      figure.ha += parcel.areaHa;
    } else if (parcel.utilisation === "unknown") {
      row.unknownParcels += 1;
    }
  }

  const rows = [...byState.values()];
  const total = zeroFigures();
  for (const row of rows) {
    addFigure(row.combined, row.idle);
    addFigure(row.combined, row.underutilised);
    addFigure(total.idle, row.idle);
    addFigure(total.underutilised, row.underutilised);
    addFigure(total.combined, row.combined);
    total.unknownParcels += row.unknownParcels;
  }
  return { rows, total };
}

/** The utilisation values this summary links to in the land register. */
export type IdleUtilisation = Extract<Utilisation, "idle" | "underutilised">;

/**
 * The land register filtered to one state and one utilisation, keeping the
 * ministry filter, so the register lists exactly the parcels counted.
 */
export function registerLinkFor(state: string, utilisation: IdleUtilisation, ministry: string | null = null): string {
  return `/land?${serialiseFilters({ ...EMPTY_FILTERS, state, ministry, utilisation: [utilisation] })}`;
}

/** "1 parcel with unknown utilisation is not included." / "3 parcels … are not included." */
export function unknownNote(count: number): string {
  return count === 1
    ? "1 parcel with unknown utilisation is not included."
    : `${count} parcels with unknown utilisation are not included.`;
}
