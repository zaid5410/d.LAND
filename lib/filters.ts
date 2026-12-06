import type { Parcel, ReviewFlag, Utilisation } from "./types";

// Parcel filters for / and /land (ARCHITECTURE.md §10.1).
//
// Filters live in URL search parameters (`state`, `ministry`, `utilisation`,
// `review`, `q`) so a filtered view can be linked to and survives a reload.
// The same pure functions run on the server, on the client and in tests.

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

export interface ParcelFilters {
  /** Exact state name, or null for all states. */
  state: string | null;
  /** Exact ministry code, or null for all ministries. */
  ministry: string | null;
  /** Observed utilisation, or null for all. */
  utilisation: Utilisation | null;
  /** Parcels whose engine result raises this review flag, or null for all (ticket 29). */
  review: ReviewFilter | null;
  /** Free-text search over parcel ID, district and ministry. Empty for none. */
  q: string;
}

export const EMPTY_FILTERS: Readonly<ParcelFilters> = Object.freeze({
  state: null,
  ministry: null,
  utilisation: null,
  review: null,
  q: "",
});

/** The URL parameters this module reads and writes, in serialisation order. */
export const FILTER_PARAMS = ["state", "ministry", "utilisation", "review", "q"] as const;

const UTILISATION_KEYS: Record<Utilisation, true> = {
  idle: true,
  underutilised: true,
  utilised: true,
  unknown: true,
};

function isUtilisation(value: string): value is Utilisation {
  return Object.hasOwn(UTILISATION_KEYS, value);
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

/** Trimmed value, or null when absent or blank. */
function readText(params: SearchParamsInput, key: string): string | null {
  const value = readParam(params, key)?.trim() ?? "";
  return value === "" ? null : value;
}

/**
 * Reads filters from URL search parameters. Unknown parameters are ignored,
 * and so is a `utilisation` or `review` value that is not a known one. Never
 * throws: a malformed URL just gives fewer filters.
 */
export function parseFilters(params: SearchParamsInput): ParcelFilters {
  const utilisation = readText(params, "utilisation")?.toLowerCase() ?? null;
  const review = readText(params, "review")?.toLowerCase() ?? null;
  return {
    state: readText(params, "state"),
    ministry: readText(params, "ministry"),
    utilisation: utilisation !== null && isUtilisation(utilisation) ? utilisation : null,
    review: review !== null && isReviewFilter(review) ? review : null,
    q: Array.from(readText(params, "q") ?? "").slice(0, SEARCH_MAX).join(""),
  };
}

/**
 * Writes filters as a query string without the leading `?`, in a fixed
 * parameter order and leaving out empty filters. No filters gives "".
 */
export function serialiseFilters(filters: ParcelFilters): string {
  const params = new URLSearchParams();
  for (const key of FILTER_PARAMS) {
    const value = filters[key]?.trim();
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
 * for the parcel; only the review filter reads them.
 */
export type FilterableParcel = Pick<Parcel, "id" | "state" | "district" | "ministry" | "utilisation"> & {
  flags?: readonly ReviewFlag[];
};

/**
 * The parcels that match every set filter, in their original order. State,
 * ministry and utilisation must match exactly; the review filter matches
 * parcels whose `flags` include it (a parcel without `flags` never matches a
 * review filter, so pass the engine's flags wherever one can be set); the
 * search matches part of the parcel ID, district or ministry, ignoring case.
 * The input is not changed.
 */
export function applyFilters<T extends FilterableParcel>(parcels: readonly T[], filters: ParcelFilters): T[] {
  const q = filters.q.trim().toLocaleLowerCase("en-GB");
  return parcels.filter(
    (p) =>
      (filters.state === null || p.state === filters.state) &&
      (filters.ministry === null || p.ministry === filters.ministry) &&
      (filters.utilisation === null || p.utilisation === filters.utilisation) &&
      (filters.review === null || (p.flags?.includes(filters.review) ?? false)) &&
      (q === "" ||
        [p.id, p.district, p.ministry].some((field) => field.toLocaleLowerCase("en-GB").includes(q))),
  );
}
