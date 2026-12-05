import type { Parcel, Utilisation } from "./types";

// Parcel filters for / and /land (ARCHITECTURE.md §10.1).
//
// Filters live in URL search parameters (`state`, `ministry`, `utilisation`,
// `q`) so a filtered view can be linked to and survives a reload. The same
// pure functions run on the server, on the client and in tests.

export interface ParcelFilters {
  /** Exact state name, or null for all states. */
  state: string | null;
  /** Exact ministry code, or null for all ministries. */
  ministry: string | null;
  /** Observed utilisation, or null for all. */
  utilisation: Utilisation | null;
  /** Free-text search over parcel ID, district, state and ministry. Empty for none. */
  q: string;
}

export const EMPTY_FILTERS: Readonly<ParcelFilters> = Object.freeze({
  state: null,
  ministry: null,
  utilisation: null,
  q: "",
});

/** The URL parameters this module reads and writes, in serialisation order. */
export const FILTER_PARAMS = ["state", "ministry", "utilisation", "q"] as const;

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
 * and so is a `utilisation` value that is not a known utilisation. Never
 * throws: a malformed URL just gives fewer filters.
 */
export function parseFilters(params: SearchParamsInput): ParcelFilters {
  const utilisation = readText(params, "utilisation")?.toLowerCase() ?? null;
  return {
    state: readText(params, "state"),
    ministry: readText(params, "ministry"),
    utilisation: utilisation !== null && isUtilisation(utilisation) ? utilisation : null,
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

/** The parcel fields the filters look at. */
export type FilterableParcel = Pick<Parcel, "id" | "state" | "district" | "ministry" | "utilisation">;

/** Search text as it is compared: trimmed and lower case. */
export function normaliseSearch(text: string): string {
  return text.trim().toLocaleLowerCase("en-GB");
}

/**
 * Whether a parcel matches normalised search text (see `normaliseSearch`):
 * part of its ID, district, state or ministry code, ignoring case. Empty text
 * matches every parcel. The land register's search and the top bar's "Find a
 * parcel" (ticket 27, `lib/find.ts`) both use it, so they always agree.
 */
export function matchesSearch(p: FilterableParcel, q: string): boolean {
  return q === "" || [p.id, p.district, p.state, p.ministry].some((field) => field.toLocaleLowerCase("en-GB").includes(q));
}

/**
 * The parcels that match every set filter, in their original order. State,
 * ministry and utilisation must match exactly; the search matches part of the
 * parcel ID, district, state or ministry, ignoring case. The input is not changed.
 */
export function applyFilters<T extends FilterableParcel>(parcels: readonly T[], filters: ParcelFilters): T[] {
  const q = normaliseSearch(filters.q);
  return parcels.filter(
    (p) =>
      (filters.state === null || p.state === filters.state) &&
      (filters.ministry === null || p.ministry === filters.ministry) &&
      (filters.utilisation === null || p.utilisation === filters.utilisation) &&
      matchesSearch(p, q),
  );
}
