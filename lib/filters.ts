import type { Outcome, Parcel, ReviewFlag, Utilisation } from "./types";

// Parcel filters and sorting for / and /land (ARCHITECTURE.md §10.1, D3).
//
// Filters live in URL search parameters (`state`, `ministry`, `utilisation`,
// `pathway`, `review`, `q`), and the land register's sort in `sort` and `dir`
// (ticket 30), so a filtered, sorted view can be linked to and survives a
// reload. The same pure functions run on the server, on the client and in tests.

/**
 * The engine review flags a page can filter by (ticket 29): the Overview's
 * "Next steps to review" link to the land register filtered by one of them.
 */
export const REVIEW_FILTERS = ["no_eligible_options", "missing_evidence"] as const satisfies readonly ReviewFlag[];
export type ReviewFilter = (typeof REVIEW_FILTERS)[number];

/** How each review filter is named on the page, for example in the register's active-filter chips. */
export const REVIEW_FILTER_LABELS: Readonly<Record<ReviewFilter, string>> = {
  no_eligible_options: "No option eligible at Gate 1",
  missing_evidence: "Missing evidence",
};

function isReviewFilter(value: string): value is ReviewFilter {
  return (REVIEW_FILTERS as readonly string[]).includes(value);
}

/** Every observed utilisation, in display order (as `UTILISATION_LABELS`). */
export const UTILISATIONS = ["idle", "underutilised", "utilised", "unknown"] as const satisfies readonly Utilisation[];

/** Every parcel outcome, in display order: the four pathways, then further review (ticket 30). */
export const PATHWAY_FILTERS = [
  "retain",
  "repurpose",
  "lease_shared",
  "consider_disposal",
  "further_review",
] as const satisfies readonly Outcome[];

export interface ParcelFilters {
  /** Exact state name, or null for all states. */
  state: string | null;
  /** Exact ministry code, or null for all ministries. */
  ministry: string | null;
  /**
   * Observed utilisations to show, in `UTILISATIONS` order without repeats;
   * empty for all. The land register's chips can pick several (ticket 30).
   */
  utilisation: readonly Utilisation[];
  /** The parcel's outcome (suggested pathway, or further review), or null for all (ticket 30). */
  pathway: Outcome | null;
  /** Parcels whose engine result raises this review flag, or null for all (ticket 29). */
  review: ReviewFilter | null;
  /** Free-text search over parcel ID, district and ministry. Empty for none. */
  q: string;
}

export const EMPTY_FILTERS: Readonly<ParcelFilters> = Object.freeze({
  state: null,
  ministry: null,
  utilisation: Object.freeze([]) as readonly Utilisation[],
  pathway: null,
  review: null,
  q: "",
});

/** The URL parameters this module reads and writes for filters, in serialisation order. */
export const FILTER_PARAMS = ["state", "ministry", "utilisation", "pathway", "review", "q"] as const;

function isUtilisation(value: string): value is Utilisation {
  return (UTILISATIONS as readonly string[]).includes(value);
}

function isPathwayFilter(value: string): value is Outcome {
  return (PATHWAY_FILTERS as readonly string[]).includes(value);
}

/**
 * Utilisations in `UTILISATIONS` order, without repeats. The URL writes them
 * comma-separated (`utilisation=idle,underutilised`).
 */
export function normaliseUtilisations(values: Iterable<Utilisation>): Utilisation[] {
  const chosen = new Set(values);
  return UTILISATIONS.filter((u) => chosen.has(u));
}

/** `values` with `value` added, or removed when it is already there. In `UTILISATIONS` order. */
export function toggleUtilisation(values: readonly Utilisation[], value: Utilisation): Utilisation[] {
  return values.includes(value) ? values.filter((v) => v !== value) : normaliseUtilisations([...values, value]);
}

/** Longest search text kept, in characters. Longer input is cut short. */
export const SEARCH_MAX = 100;

/**
 * Anything that holds URL search parameters: `URLSearchParams` (including
 * Next.js's read-only version from `useSearchParams`) or the plain object a
 * server page receives as `searchParams`.
 */
export type SearchParamsInput =
  | Pick<URLSearchParams, "get">
  | Readonly<Record<string, string | readonly string[] | undefined>>;

function readParam(params: SearchParamsInput, key: string): string | null {
  if (typeof (params as Pick<URLSearchParams, "get">).get === "function") {
    return (params as Pick<URLSearchParams, "get">).get(key);
  }
  const value = (params as Readonly<Record<string, string | readonly string[] | undefined>>)[key];
  if (Array.isArray(value)) return value[0] ?? null;
  return typeof value === "string" ? value : null;
}

/** Trimmed value, or null when absent or blank. Shared with the summary pages' own URL parameters (ticket 31). */
export function readText(params: SearchParamsInput, key: string): string | null {
  const value = readParam(params, key)?.trim() ?? "";
  return value === "" ? null : value;
}

/**
 * Reads filters from URL search parameters. Unknown parameters are ignored,
 * and so is a `utilisation`, `pathway` or `review` value that is not a known
 * one (a utilisation list keeps the known values). Never throws: a malformed
 * URL just gives fewer filters.
 */
export function parseFilters(params: SearchParamsInput): ParcelFilters {
  const utilisation = (readText(params, "utilisation")?.toLowerCase() ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(isUtilisation);
  const pathway = readText(params, "pathway")?.toLowerCase() ?? null;
  const review = readText(params, "review")?.toLowerCase() ?? null;
  return {
    state: readText(params, "state"),
    ministry: readText(params, "ministry"),
    utilisation: normaliseUtilisations(utilisation),
    pathway: pathway !== null && isPathwayFilter(pathway) ? pathway : null,
    review: review !== null && isReviewFilter(review) ? review : null,
    q: searchInUrl(readText(params, "q") ?? ""),
  };
}

/** A search box's text as the URL will hold it: trimmed and cut to `SEARCH_MAX` characters, as `parseFilters` reads it. */
export function searchInUrl(text: string): string {
  return Array.from(text.trim()).slice(0, SEARCH_MAX).join("");
}

/** One filter's value as written in the URL, or "" when it is not set. */
function filterValue(filters: ParcelFilters, key: (typeof FILTER_PARAMS)[number]): string {
  if (key === "utilisation") return normaliseUtilisations(filters.utilisation).join(",");
  return filters[key]?.trim() ?? "";
}

/**
 * Writes filters as a query string without the leading `?`, in a fixed
 * parameter order and leaving out empty filters. No filters gives "".
 */
export function serialiseFilters(filters: ParcelFilters): string {
  const params = new URLSearchParams();
  for (const key of FILTER_PARAMS) {
    const value = filterValue(filters, key);
    if (value) params.set(key, value);
  }
  return params.toString();
}

/** True when any filter is set. */
export function hasActiveFilters(filters: ParcelFilters): boolean {
  return serialiseFilters(filters) !== "";
}

/**
 * The parcel fields the filters look at. `flags` are the engine's review flags
 * for the parcel, and `outcome` its outcome; only the review and pathway
 * filters read them.
 */
export type FilterableParcel = Pick<Parcel, "id" | "state" | "district" | "ministry" | "utilisation"> & {
  flags?: readonly ReviewFlag[];
  outcome?: Outcome;
};

/**
 * The parcels that match every set filter, in their original order. State,
 * ministry and pathway must match exactly; utilisation must be one of those
 * chosen; the review filter matches parcels whose `flags` include it, and the
 * pathway filter parcels whose `outcome` is it (a parcel without `flags` or
 * `outcome` never matches those filters, so pass the engine's result wherever
 * one can be set); the search matches part of the parcel ID, district or
 * ministry, ignoring case. The input is not changed.
 */
export function applyFilters<T extends FilterableParcel>(parcels: readonly T[], filters: ParcelFilters): T[] {
  const q = filters.q.trim().toLocaleLowerCase("en-GB");
  return parcels.filter(
    (p) =>
      (filters.state === null || p.state === filters.state) &&
      (filters.ministry === null || p.ministry === filters.ministry) &&
      (filters.utilisation.length === 0 || filters.utilisation.includes(p.utilisation)) &&
      (filters.pathway === null || p.outcome === filters.pathway) &&
      (filters.review === null || (p.flags?.includes(filters.review) ?? false)) &&
      (q === "" ||
        [p.id, p.district, p.ministry].some((field) => field.toLocaleLowerCase("en-GB").includes(q))),
  );
}

// ---------------------------------------------------------------------------
// Sorting (ticket 30)

/** The land register's sortable columns, as written in `?sort=`. */
export const SORT_KEYS = ["parcel", "district", "ministry", "area", "utilisation", "pathway"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

export interface ParcelSort {
  key: SortKey;
  dir: SortDir;
}

/** With no sort in the URL: parcel ID, A to Z (the order the parcels load in, §9.5). */
export const DEFAULT_SORT: Readonly<ParcelSort> = Object.freeze({ key: "parcel", dir: "asc" });

/** The URL parameters the sort is held in. */
export const SORT_PARAMS = ["sort", "dir"] as const;

function isSortKey(value: string): value is SortKey {
  return (SORT_KEYS as readonly string[]).includes(value);
}

/** The direction a column sorts in when first chosen: area largest first, the others A to Z. */
export function defaultDirection(key: SortKey): SortDir {
  return key === "area" ? "desc" : "asc";
}

/**
 * Reads the sort from URL search parameters. An unknown `sort` gives the
 * default sort; a missing or unknown `dir` gives the column's own default
 * direction. Never throws.
 */
export function parseSort(params: SearchParamsInput): ParcelSort {
  const rawKey = readText(params, "sort")?.toLowerCase() ?? null;
  const key = rawKey !== null && isSortKey(rawKey) ? rawKey : DEFAULT_SORT.key;
  const rawDir = readText(params, "dir")?.toLowerCase() ?? null;
  const dir = rawDir === "asc" || rawDir === "desc" ? rawDir : defaultDirection(key);
  return { key, dir };
}

/** Writes the sort as `sort=…&dir=…`, or "" for the default sort. */
export function serialiseSort(sort: ParcelSort): string {
  if (sort.key === DEFAULT_SORT.key && sort.dir === DEFAULT_SORT.dir) return "";
  return new URLSearchParams({ sort: sort.key, dir: sort.dir }).toString();
}

/**
 * The sort after a column header is activated: the same column turns round;
 * another column starts in its own default direction.
 */
export function nextSort(current: ParcelSort, key: SortKey): ParcelSort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: defaultDirection(key) };
}

/** The parcel fields sorting reads. */
export type SortableParcel = Pick<Parcel, "id" | "state" | "district" | "ministry" | "utilisation" | "areaHa"> & {
  outcome: Outcome;
};

const compareText = (a: string, b: string) => a.localeCompare(b, "en-GB", { sensitivity: "base", numeric: true });

/** Compares two parcels by one column, ascending. Ties are 0. */
function compareBy(key: SortKey, a: SortableParcel, b: SortableParcel): number {
  switch (key) {
    case "parcel":
      return compareText(a.id, b.id);
    case "district":
      return compareText(a.district, b.district) || compareText(a.state, b.state);
    case "ministry":
      return compareText(a.ministry, b.ministry);
    case "area":
      return a.areaHa - b.areaHa;
    case "utilisation":
      return UTILISATIONS.indexOf(a.utilisation) - UTILISATIONS.indexOf(b.utilisation);
    case "pathway":
      return PATHWAY_FILTERS.indexOf(a.outcome) - PATHWAY_FILTERS.indexOf(b.outcome);
  }
}

/**
 * The parcels in sort order, as a new array. Utilisation sorts in display
 * order (idle, underutilised, utilised, unknown) and pathway in its own
 * (retain, repurpose, lease or shared use, consider disposal, further review),
 * not A to Z. Rows that tie keep to parcel ID, A to Z, whichever the
 * direction, so the order is always the same. The input is not changed.
 */
export function sortParcels<T extends SortableParcel>(parcels: readonly T[], sort: ParcelSort): T[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...parcels].sort((a, b) => sign * compareBy(sort.key, a, b) || compareText(a.id, b.id));
}
