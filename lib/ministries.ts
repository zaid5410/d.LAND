import { ministryInfo } from "./config/ministries";
import { EMPTY_FILTERS, parseFilters, readText, serialiseFilters, type SearchParamsInput, type SortDir } from "./filters";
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

// ---------------------------------------------------------------------------
// The land-by-ministry table (ticket 31; artboard 6 · Admin, land by ministry)

/** What the bars and the share column count: hectares or parcels. */
export type MinistryUnit = "ha" | "parcels";

/** The table's sortable columns, as written in `?sort=`. */
export const MINISTRY_SORT_KEYS = ["ministry", "parcels", "ha", "utilisation", "share"] as const;
export type MinistrySortKey = (typeof MINISTRY_SORT_KEYS)[number];

export interface MinistrySort {
  key: MinistrySortKey;
  dir: SortDir;
}

/** With no sort in the URL: total area, largest first (the order `summariseByMinistry` gives). */
export const DEFAULT_MINISTRY_SORT: Readonly<MinistrySort> = Object.freeze({ key: "ha", dir: "desc" });

/** Everything the page keeps in its URL (D3): the filters, the unit and the sort. */
export interface MinistryView {
  state: string | null;
  /** Text to find in a ministry's code or name. "" for none. */
  q: string;
  unit: MinistryUnit;
  sort: MinistrySort;
}

export const DEFAULT_MINISTRY_VIEW: Readonly<MinistryView> = Object.freeze({
  state: null,
  q: "",
  unit: "ha",
  sort: DEFAULT_MINISTRY_SORT,
});

function isMinistrySortKey(value: string): value is MinistrySortKey {
  return (MINISTRY_SORT_KEYS as readonly string[]).includes(value);
}

/** The direction a column sorts in when first chosen: names A to Z, figures largest first. */
export function ministrySortDirection(key: MinistrySortKey): SortDir {
  return key === "ministry" ? "asc" : "desc";
}

/**
 * Reads the page's view from URL search parameters: `state`, `q`, `unit`
 * (`unit=parcels`), `sort` and `dir`. Other parameters are ignored, and an
 * unknown value gives the default. Never throws.
 */
export function parseMinistryView(params: SearchParamsInput): MinistryView {
  const { state, q } = parseFilters(params);
  const rawKey = readText(params, "sort")?.toLowerCase() ?? null;
  const key = rawKey !== null && isMinistrySortKey(rawKey) ? rawKey : DEFAULT_MINISTRY_SORT.key;
  const rawDir = readText(params, "dir")?.toLowerCase() ?? null;
  const dir = rawDir === "asc" || rawDir === "desc" ? rawDir : ministrySortDirection(key);
  const unit = readText(params, "unit")?.toLowerCase() === "parcels" ? "parcels" : "ha";
  return { state, q, unit, sort: { key, dir } };
}

/** The page's link for a view, leaving out whatever is at its default. Pure. */
export function ministryViewHref(view: MinistryView): string {
  const params = new URLSearchParams();
  if (view.state?.trim()) params.set("state", view.state.trim());
  if (view.q.trim()) params.set("q", view.q.trim());
  if (view.unit !== "ha") params.set("unit", view.unit);
  if (view.sort.key !== DEFAULT_MINISTRY_SORT.key || view.sort.dir !== DEFAULT_MINISTRY_SORT.dir) {
    params.set("sort", view.sort.key);
    params.set("dir", view.sort.dir);
  }
  const query = params.toString();
  return query ? `/admin/ministries?${query}` : "/admin/ministries";
}

/** The sort after a column header is activated: the same column turns round; another starts in its own direction. */
export function nextMinistrySort(current: MinistrySort, key: MinistrySortKey): MinistrySort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: ministrySortDirection(key) };
}

/** Column names, as the table headers show them. The share column names its unit. */
export function ministrySortLabel(key: MinistrySortKey, unit: MinistryUnit): string {
  switch (key) {
    case "ministry":
      return "Ministry";
    case "parcels":
      return "Parcels";
    case "ha":
      return "Hectares";
    case "utilisation":
      return "By utilisation";
    case "share":
      return unit === "ha" ? "Share of ha" : "Share of parcels";
  }
}

/** The sort in words, for the caption: "Hectares, largest first". Pure. */
export function ministrySortText(sort: MinistrySort, unit: MinistryUnit): string {
  let words: readonly [string, string];
  if (sort.key === "ministry") words = ["A to Z", "Z to A"];
  else if (sort.key === "utilisation") words = ["least idle or underutilised first", "most idle or underutilised first"];
  else words = ["smallest first", "largest first"];
  return `${ministrySortLabel(sort.key, unit)}, ${words[sort.dir === "asc" ? 0 : 1]}`;
}

/** A figure in the chosen unit. */
export function inUnit(figure: LandFigure, unit: MinistryUnit): number {
  return unit === "ha" ? figure.ha : figure.parcels;
}

/** A row's share of all the parcels or hectares summarised, in the chosen unit. Null for a share of nothing. */
export function shareInUnit(figures: MinistryFigures, unit: MinistryUnit): number | null {
  return unit === "ha" ? figures.areaShare : figures.parcelShare;
}

/**
 * The part of a row that is idle or underutilised, as a percentage of the
 * row in the chosen unit (0–100), or null for a row of nothing. What the
 * "By utilisation" column sorts by.
 */
export function idleShare(figures: MinistryFigures, unit: MinistryUnit): number | null {
  const whole = inUnit(figures, unit);
  if (whole === 0) return null;
  return ((inUnit(figures.byUtilisation.idle, unit) + inUnit(figures.byUtilisation.underutilised, unit)) / whole) * 100;
}

/** The short letter each utilisation has in the bars' text, keyed below the table. */
export const UTILISATION_LETTERS: Readonly<Record<Utilisation, string>> = {
  idle: "I",
  underutilised: "U",
  utilised: "T",
  unknown: "N",
};

/** One part of a 100% utilisation bar. */
export interface SplitPart {
  utilisation: Utilisation;
  /** Hectares or parcels, in the unit chosen. */
  value: number;
  /** Share of the row, 0–100. The parts of a row with any land add up to 100. */
  percent: number;
}

/**
 * A row's 100% bar: one part per utilisation, in `SUMMARY_UTILISATIONS`
 * order, each with its value and its share of the row in the chosen unit.
 * Parts of nothing are left out. Pure.
 */
export function utilisationSplit(figures: MinistryFigures, unit: MinistryUnit): SplitPart[] {
  const whole = inUnit(figures, unit);
  return SUMMARY_UTILISATIONS.map((utilisation) => {
    const value = inUnit(figures.byUtilisation[utilisation], unit);
    return { utilisation, value, percent: whole === 0 ? 0 : (value / whole) * 100 };
  }).filter((part) => part.value > 0);
}

const compareText = (a: string, b: string) => a.localeCompare(b, "en-GB", { sensitivity: "base" });

/**
 * The rows the table shows, in order: those whose code or English or Malay
 * name contains the search text (ignoring case), sorted by the chosen column
 * in the chosen unit. Rows that tie fall back to total area, largest first,
 * then code, whichever the direction, so the order is always the same. The
 * input is not changed. The total is not a row here: the page always shows it
 * last. Pure.
 */
export function ministryRowsShown<T extends MinistryRow>(rows: readonly T[], view: MinistryView): T[] {
  const q = view.q.trim().toLowerCase();
  const sign = view.sort.dir === "asc" ? 1 : -1;
  const value = (row: T): number => {
    switch (view.sort.key) {
      case "ministry":
        return 0;
      case "parcels":
        return row.parcels;
      case "ha":
        return row.ha;
      // A share of nothing (null) sorts below every real share. No row has
      // one today: a row exists only for a ministry holding parcels, and
      // every parcel's area is above 0 (validation, §9.4).
      case "utilisation":
        return idleShare(row, view.unit) ?? -1;
      case "share":
        return shareInUnit(row, view.unit) ?? -1;
    }
  };
  const compare = (a: T, b: T) => (view.sort.key === "ministry" ? compareText(a.code, b.code) : value(a) - value(b));
  return rows
    .filter((row) => q === "" || [row.code, row.nameEn, row.nameMs].some((text) => text.toLowerCase().includes(q)))
    .sort((a, b) => sign * compare(a, b) || b.ha - a.ha || compareText(a.code, b.code));
}
