import { deepFreeze } from "./deep-freeze";
import { isStateName, type StateName } from "./geography";

// The idle-land figure for Pesuruhjaya Tanah Persekutuan (PTP), across Malaysia,
// for learning only (ticket 34, D24; ARCHITECTURE.md §10.2, §16).
//
// The number and area of idle federal lots held by PTP, by state, from the
// owner's MyLand extract. Totals by state only, by owner's decision: no lot, PT
// or title numbers, file numbers, mukim, district, dates or land-use notes from
// the list are held here or anywhere else in d.LAND, and the extract is never
// committed. A unit test (tests/ptp-idle-figure.test.ts) rejects any field
// beyond the ones below.
//
// A lot counts as idle when the list notes no federal development plan for it
// ("TIADA URUSAN"); the rented lots ("ADA URUSAN PENYEWAAN") are left out.
//
// The figure is shown beside the synthetic data, never added to its totals,
// and always marked as for learning only, not for official use. Its lots in
// W.P. Kuala Lumpur come from a different list from the Kuala Lumpur figure
// (lib/config/kl-idle-figure.ts) and are never added to it.

export interface PtpFigureSource {
  /** The system the list was taken from. */
  system: string;
  /** The list's title, as printed. */
  title: string;
  /** The date the list's status notes are as at (YYYY-MM-DD). */
  asOf: string;
  /** The latest title registration date among the counted lots (YYYY-MM-DD). */
  latestRegistration: string;
  /** How many lots the list holds in all, before the idle rule is applied. */
  lotsListed: number;
}

export interface PtpFigureStateRow {
  /** A state or federal territory name from lib/config/geography.ts. */
  state: string;
  /** Number of idle lots in this state. */
  lots: number;
  /** Their combined area in hectares, as the list gives it. */
  areaHa: number;
}

export interface PtpIdleFigure {
  /** The holder of the land, as the list names it. */
  holder: string;
  utilisation: "idle";
  source: PtpFigureSource;
  rows: readonly PtpFigureStateRow[];
}

export const PTP_IDLE_FIGURE: PtpIdleFigure = deepFreeze({
  holder: "Pesuruhjaya Tanah Persekutuan (PTP)",
  utilisation: "idle",
  source: {
    system: "MyLand",
    title: "Senarai Tanah Milik Persekutuan Mengikut Kementerian",
    asOf: "2026-04-24",
    latestRegistration: "2021-04-21",
    lotsListed: 60,
  },
  rows: [
    { state: "W.P. Labuan", lots: 1, areaHa: 101.3 },
    { state: "Selangor", lots: 3, areaHa: 75.48609 },
    { state: "Terengganu", lots: 15, areaHa: 23.90402 },
    { state: "Negeri Sembilan", lots: 2, areaHa: 18.91235 },
    { state: "W.P. Kuala Lumpur", lots: 4, areaHa: 5.5371 },
    { state: "Perak", lots: 5, areaHa: 4.37249 },
    { state: "Melaka", lots: 20, areaHa: 2.7151 },
    { state: "Sabah", lots: 1, areaHa: 0.614 },
    { state: "Sarawak", lots: 1, areaHa: 0.6055 },
    { state: "Pahang", lots: 1, areaHa: 0.4046 },
    { state: "Pulau Pinang", lots: 1, areaHa: 0.3785 },
    { state: "Kelantan", lots: 2, areaHa: 0.3025 },
    { state: "Johor", lots: 2, areaHa: 0.15075 },
  ],
});

export interface PtpFigureTotals {
  lots: number;
  ha: number;
}

/** The figure's total lots and hectares, summed from its rows. */
export function ptpFigureTotals(figure: PtpIdleFigure): PtpFigureTotals {
  return {
    lots: figure.rows.reduce((sum, row) => sum + row.lots, 0),
    ha: figure.rows.reduce((sum, row) => sum + row.areaHa, 0),
  };
}

export interface PtpFigureDisplayRow {
  state: StateName;
  lots: number;
  ha: number;
  /** Share of the figure's total area, as a percentage (0–100). */
  sharePct: number;
}

/**
 * The rows for display: each with its share of the area, largest area first
 * (ties by state name). Throws if a state is not in geography.ts, which the
 * unit tests rule out.
 */
export function ptpFigureRows(figure: PtpIdleFigure): PtpFigureDisplayRow[] {
  const total = ptpFigureTotals(figure).ha;
  return figure.rows
    .map((row) => {
      if (!isStateName(row.state)) throw new Error(`Unknown state in the PTP idle-land figure: ${row.state}`);
      return {
        state: row.state,
        lots: row.lots,
        ha: row.areaHa,
        sharePct: total > 0 ? (row.areaHa / total) * 100 : 0,
      };
    })
    .sort((a, b) => b.ha - a.ha || (a.state < b.state ? -1 : a.state > b.state ? 1 : 0));
}
