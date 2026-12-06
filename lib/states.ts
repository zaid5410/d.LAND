import { STATE_NAMES, type StateName } from "./config/geography";
import { EMPTY_FILTERS, parseFilters, readText, serialiseFilters, type SearchParamsInput, type SortDir } from "./filters";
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

// ---------------------------------------------------------------------------
// The summary-by-state table (ticket 31; artboard 5 · By state)

/** A state's row in the table: the idle figures, unchanged, plus every parcel in it. */
export interface StateTableRow extends StateIdleRow {
  /** Every parcel in the state, whatever its utilisation. */
  all: LandFigure;
}

export interface StateTable {
  /** All 16 states and federal territories in `geography.ts` order. */
  rows: StateTableRow[];
  /** Malaysia: the sum of the rows. */
  total: IdleFigures & { all: LandFigure };
}

/**
 * `summariseIdleByState`, unchanged, with each state's and Malaysia's parcel
 * count and area added, whatever their utilisation, for the table's "All
 * parcels" column. The parcels are the page's filtered list. Pure.
 */
export function summariseStateTable(parcels: readonly IdleParcel[]): StateTable {
  const { rows, total } = summariseIdleByState(parcels);
  const all = new Map<string, LandFigure>(rows.map((r) => [r.state, { parcels: 0, ha: 0 }]));
  for (const parcel of parcels) {
    const figure = all.get(parcel.state)!;
    figure.parcels += 1;
    figure.ha += parcel.areaHa;
  }
  const tableRows = rows.map((row) => ({ ...row, all: all.get(row.state)! }));
  const allTotal = { parcels: 0, ha: 0 };
  for (const row of tableRows) addFigure(allTotal, row.all);
  return { rows: tableRows, total: { ...total, all: allTotal } };
}

/** The table's sortable columns, as written in `?sort=`. */
export const STATE_SORT_KEYS = ["state", "idle", "underutilised", "combined", "all"] as const;
export type StateSortKey = (typeof STATE_SORT_KEYS)[number];

export interface StateSort {
  key: StateSortKey;
  dir: SortDir;
}

/** With no sort in the URL: idle plus underutilised hectares, largest first, as on the artboard. */
export const DEFAULT_STATE_SORT: Readonly<StateSort> = Object.freeze({ key: "combined", dir: "desc" });

/** Everything the page keeps in its URL (D3): the filters, the switch and the sort. */
export interface StateView {
  ministry: string | null;
  /** Text to find in a state's name. "" for none. */
  q: string;
  /** Hide the states with no idle or underutilised parcels. */
  hideEmpty: boolean;
  sort: StateSort;
}

export const DEFAULT_STATE_VIEW: Readonly<StateView> = Object.freeze({
  ministry: null,
  q: "",
  hideEmpty: false,
  sort: DEFAULT_STATE_SORT,
});

function isStateSortKey(value: string): value is StateSortKey {
  return (STATE_SORT_KEYS as readonly string[]).includes(value);
}

/** The direction a column sorts in when first chosen: names A to Z, figures largest first. */
export function stateSortDirection(key: StateSortKey): SortDir {
  return key === "state" ? "asc" : "desc";
}

/**
 * Reads the page's view from URL search parameters: `ministry`, `q`, `hide`
 * (`hide=empty`), `sort` and `dir`. Other parameters are ignored, and an
 * unknown value gives the default. Never throws.
 */
export function parseStateView(params: SearchParamsInput): StateView {
  const { ministry, q } = parseFilters(params);
  const rawKey = readText(params, "sort")?.toLowerCase() ?? null;
  const key = rawKey !== null && isStateSortKey(rawKey) ? rawKey : DEFAULT_STATE_SORT.key;
  const rawDir = readText(params, "dir")?.toLowerCase() ?? null;
  const dir = rawDir === "asc" || rawDir === "desc" ? rawDir : stateSortDirection(key);
  return { ministry, q, hideEmpty: readText(params, "hide")?.toLowerCase() === "empty", sort: { key, dir } };
}

/** The page's link for a view, leaving out whatever is at its default. Pure. */
export function stateViewHref(view: StateView): string {
  const params = new URLSearchParams();
  if (view.ministry?.trim()) params.set("ministry", view.ministry.trim());
  if (view.q.trim()) params.set("q", view.q.trim());
  if (view.hideEmpty) params.set("hide", "empty");
  if (view.sort.key !== DEFAULT_STATE_SORT.key || view.sort.dir !== DEFAULT_STATE_SORT.dir) {
    params.set("sort", view.sort.key);
    params.set("dir", view.sort.dir);
  }
  const query = params.toString();
  return query ? `/states?${query}` : "/states";
}

/** The sort after a column header is activated: the same column turns round; another starts in its own direction. */
export function nextStateSort(current: StateSort, key: StateSortKey): StateSort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: stateSortDirection(key) };
}

/** Column names, as the table headers and its caption show them. */
export const STATE_SORT_LABELS: Readonly<Record<StateSortKey, string>> = {
  state: "State or territory",
  idle: "Idle",
  underutilised: "Underutilised",
  combined: "Idle + underutilised",
  all: "All parcels",
};

/** The sort in words, for the caption: "Idle + underutilised, largest first". Pure. */
export function stateSortText(sort: StateSort): string {
  const words = sort.key === "state" ? ["A to Z", "Z to A"] : ["smallest first", "largest first"];
  return `${STATE_SORT_LABELS[sort.key]}, ${words[sort.dir === "asc" ? 0 : 1]}`;
}

const compareText = (a: string, b: string) => a.localeCompare(b, "en-GB", { sensitivity: "base" });

/**
 * The rows the table shows, in order: those whose name contains the search
 * text (ignoring case), without those with no idle or underutilised parcels
 * when `hideEmpty` is set, sorted by the chosen column. A figure column sorts
 * by hectares, then parcels; rows that tie keep the fixed order of
 * `geography.ts`, whichever the direction. The input is not changed. The
 * Malaysia total is not a row here: the page always shows it last. Pure.
 */
export function stateRowsShown<T extends StateTableRow>(rows: readonly T[], view: StateView): T[] {
  const q = view.q.trim().toLowerCase();
  const order = (row: T) => STATE_NAMES.indexOf(row.state);
  const sign = view.sort.dir === "asc" ? 1 : -1;
  const key = view.sort.key;
  const compare = (a: T, b: T): number => {
    if (key === "state") return compareText(a.state, b.state);
    return a[key].ha - b[key].ha || a[key].parcels - b[key].parcels;
  };
  return rows
    .filter((row) => (q === "" || row.state.toLowerCase().includes(q)) && (!view.hideEmpty || row.combined.parcels > 0))
    .sort((a, b) => sign * compare(a, b) || order(a) - order(b));
}

/**
 * The largest idle plus underutilised area of any state, which every bar is
 * drawn against, so the bars share one scale. Taken over every state for the
 * ministry chosen, not only the states shown, so searching or hiding states
 * never rescales the bars. 0 when there is none. Pure.
 */
export function stateBarScale(rows: readonly StateIdleRow[]): { state: StateName | null; ha: number } {
  let largest: StateIdleRow | null = null;
  for (const row of rows) if (row.combined.ha > (largest?.combined.ha ?? 0)) largest = row;
  return { state: largest?.state ?? null, ha: largest?.combined.ha ?? 0 };
}
