import { ministryInfo } from "./config/ministries";
import { EMPTY_FILTERS, serialiseFilters } from "./filters";
import type { Parcel, Utilisation } from "./types";

// Land summary by ministry, for administrators (ticket 24; ARCHITECTURE.md
// §10.2, §10.3, D20).
//
// Pure: the same parcels always give the same summary. Every figure comes from
// the parcels passed in, already filtered by the caller (for example by
// state). Parcels whose utilisation is `unknown` are counted in their
// ministry's totals and shown in their own `unknown` column, never folded into
// another value ("Null means unknown", §2).

/** A number of parcels and their total area. */
export interface LandFigure {
  parcels: number;
  /** Total area in hectares. */
  ha: number;
}

/** Every utilisation value, in the order the summary shows them. */
export const SUMMARY_UTILISATIONS: readonly Utilisation[] = ["idle", "underutilised", "utilised", "unknown"];

/** The figures for one ministry, or for all of them. */
export interface MinistryFigures extends LandFigure {
  /** Parcels and hectares for each utilisation. The four always add up to the totals above. */
  byUtilisation: Record<Utilisation, LandFigure>;
  /**
   * Share of all summarised parcels, as a percentage (0–100). Null when there
   * are no parcels at all, so a share of nothing is never shown as 0%.
   */
  parcelShare: number | null;
  /** Share of all summarised hectares, as a percentage (0–100). Null when the total area is 0. */
  areaShare: number | null;
}

export interface MinistryRow extends MinistryFigures {
  /** The code the data uses, for example "KKM". */
  code: string;
  /** Full name in English. */
  nameEn: string;
  /** Full name in Malay. */
  nameMs: string;
}

export interface MinistrySummary {
  /** One row per ministry holding at least one of the parcels, largest total area first. */
  rows: MinistryRow[];
  /** All ministries: the sum of the rows. */
  total: MinistryFigures;
}

/** The parcel fields the summary reads. */
export type MinistryParcel = Pick<Parcel, "ministry" | "areaHa" | "utilisation">;

function zeroByUtilisation(): Record<Utilisation, LandFigure> {
  return {
    idle: { parcels: 0, ha: 0 },
    underutilised: { parcels: 0, ha: 0 },
    utilised: { parcels: 0, ha: 0 },
    unknown: { parcels: 0, ha: 0 },
  };
}

function share(part: number, whole: number): number | null {
  return whole === 0 ? null : (part / whole) * 100;
}

/**
 * For each ministry holding any of `parcels`: the number of parcels and total
 * hectares, split by utilisation, and its share of all the parcels and all
 * the hectares. Rows are sorted by total area, largest first (then by parcel
 * count, then by code, so the order is always the same). The total is the sum
 * of the rows.
 *
 * Throws a RangeError for a parcel whose ministry is not in
 * `lib/config/ministries.ts`: data reaching the screens has already been
 * validated (§9.4), so such a parcel is a bug, and leaving it out would make
 * the total quietly wrong.
 */
export function summariseByMinistry(parcels: readonly MinistryParcel[]): MinistrySummary {
  const byCode = new Map<string, { parcels: number; ha: number; byUtilisation: Record<Utilisation, LandFigure> }>();

  for (const parcel of parcels) {
    if (!ministryInfo(parcel.ministry)) {
      throw new RangeError(`Unknown ministry "${parcel.ministry}": not listed in lib/config/ministries.ts`);
    }
    let figures = byCode.get(parcel.ministry);
    if (!figures) {
      figures = { parcels: 0, ha: 0, byUtilisation: zeroByUtilisation() };
      byCode.set(parcel.ministry, figures);
    }
    figures.parcels += 1;
    figures.ha += parcel.areaHa;
    const part = figures.byUtilisation[parcel.utilisation];
    part.parcels += 1;
    part.ha += parcel.areaHa;
  }

  const total = { parcels: 0, ha: 0, byUtilisation: zeroByUtilisation() };
  for (const figures of byCode.values()) {
    total.parcels += figures.parcels;
    total.ha += figures.ha;
    for (const u of SUMMARY_UTILISATIONS) {
      total.byUtilisation[u].parcels += figures.byUtilisation[u].parcels;
      total.byUtilisation[u].ha += figures.byUtilisation[u].ha;
    }
  }

  const rows: MinistryRow[] = [...byCode.entries()].map(([code, figures]) => {
    const info = ministryInfo(code)!;
    return {
      code,
      nameEn: info.nameEn,
      nameMs: info.nameMs,
      ...figures,
      parcelShare: share(figures.parcels, total.parcels),
      areaShare: share(figures.ha, total.ha),
    };
  });
  rows.sort((a, b) => b.ha - a.ha || b.parcels - a.parcels || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));

  return {
    rows,
    total: {
      ...total,
      parcelShare: total.parcels === 0 ? null : 100,
      areaShare: total.ha === 0 ? null : 100,
    },
  };
}

/**
 * The land register filtered to one ministry, keeping the state filter, so
 * the register lists exactly the parcels counted in that ministry's row.
 */
export function ministryRegisterLink(ministry: string, state: string | null = null): string {
  return `/land?${serialiseFilters({ ...EMPTY_FILTERS, state, ministry })}`;
}
