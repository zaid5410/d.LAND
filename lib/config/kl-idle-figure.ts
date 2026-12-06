import { ministryInfo } from "./ministries";

// The Kuala Lumpur idle-land figure, for learning only (ticket 33, D24;
// ARCHITECTURE.md §10.2, §16).
//
// The number and area of idle federal lots in W.P. Kuala Lumpur, by ministry,
// from JKPTG WPKL's list. Totals only, by owner's decision: no lot, PT or title
// numbers, coordinates, place names or notes from the list are held here or
// anywhere else in d.LAND, and the source PDF is never committed. A unit test
// (tests/kl-idle-figure.test.ts) rejects any field beyond the ones below.
//
// The figure is shown beside the synthetic data, never added to its totals,
// and always marked as for learning only, not for official use.

export interface FigureSource {
  /** Who published the list. */
  publisher: string;
  /** The unit within the publisher. */
  unit: string;
  /** The list's title, as printed. */
  title: string;
  /** The date the list was issued, or null when it is undated. */
  asOf: string | null;
  /** The latest title registration date in the list (YYYY-MM-DD): the list is at least this recent. */
  latestRegistration: string;
}

export interface FigureMinistryRow {
  /** A ministry code from lib/config/ministries.ts. */
  ministry: string;
  /** Number of idle lots this ministry holds. */
  lots: number;
  /** Their combined area in square metres, as the list gives it. */
  areaM2: number;
}

export interface IdleLandFigure {
  state: string;
  utilisation: "idle";
  source: FigureSource;
  rows: readonly FigureMinistryRow[];
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

export const KL_IDLE_FIGURE: IdleLandFigure = deepFreeze({
  state: "W.P. Kuala Lumpur",
  utilisation: "idle",
  source: {
    publisher: "Jabatan Ketua Pengarah Tanah dan Galian (JKPTG) W.P. Kuala Lumpur",
    unit: "Unit Tanah Persekutuan",
    title: "Senarai Tanah Terbiar di Wilayah Persekutuan Kuala Lumpur",
    asOf: null,
    latestRegistration: "2025-01-21",
  },
  rows: [
    { ministry: "KPKT", lots: 1, areaM2: 145_719.21 },
    { ministry: "KKD", lots: 1, areaM2: 90_800 },
    { ministry: "KPM", lots: 4, areaM2: 90_194 },
    { ministry: "KPKM", lots: 3, areaM2: 47_619 },
    { ministry: "JPM", lots: 2, areaM2: 42_209 },
  ],
});

const M2_PER_HECTARE = 10_000;

export interface FigureTotals {
  lots: number;
  ha: number;
}

/** The figure's total lots and hectares, summed from its rows. */
export function figureTotals(figure: IdleLandFigure): FigureTotals {
  const lots = figure.rows.reduce((sum, row) => sum + row.lots, 0);
  const areaM2 = figure.rows.reduce((sum, row) => sum + row.areaM2, 0);
  return { lots, ha: areaM2 / M2_PER_HECTARE };
}

export interface FigureDisplayRow {
  ministry: string;
  nameEn: string;
  nameMs: string;
  lots: number;
  ha: number;
  /** Share of the figure's total area, as a percentage (0–100). */
  sharePct: number;
}

/**
 * The rows for display: each with its ministry's names, hectares and share of
 * the area, largest area first (ties by code). Throws if a ministry code is not
 * in ministries.ts, which the unit tests rule out.
 */
export function figureRows(figure: IdleLandFigure): FigureDisplayRow[] {
  const total = figure.rows.reduce((sum, row) => sum + row.areaM2, 0);
  return figure.rows
    .map((row) => {
      const info = ministryInfo(row.ministry);
      if (!info) throw new Error(`Unknown ministry code in the Kuala Lumpur idle-land figure: ${row.ministry}`);
      return {
        ministry: row.ministry,
        nameEn: info.nameEn,
        nameMs: info.nameMs,
        lots: row.lots,
        ha: row.areaM2 / M2_PER_HECTARE,
        sharePct: total > 0 ? (row.areaM2 / total) * 100 : 0,
      };
    })
    .sort((a, b) => b.ha - a.ha || (a.ministry < b.ministry ? -1 : a.ministry > b.ministry ? 1 : 0));
}
