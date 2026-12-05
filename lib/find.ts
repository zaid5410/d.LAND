import {
  EMPTY_FILTERS,
  matchesSearch,
  normaliseSearch,
  SEARCH_MAX,
  serialiseFilters,
  type FilterableParcel,
} from "./filters";

// "Find a parcel" in the top bar (ticket 27, D23; ARCHITECTURE.md §10.2).
//
// The search form sends its text to /find, which looks the parcels up and
// redirects to the page this function chooses. It matches exactly what the
// land register's search matches (`matchesSearch`): part of the parcel ID,
// district, state or ministry code, ignoring case.

/** Where "Find a parcel" goes for `text`. */
export function findDestination(parcels: readonly FilterableParcel[], text: string): string {
  // The same length limit as the register's search, so the register shows what was searched.
  const kept = Array.from(text.trim()).slice(0, SEARCH_MAX).join("");
  const q = normaliseSearch(kept);
  if (q === "") return "/land";

  // A full parcel ID goes straight to that parcel, even if it is also part of a longer ID.
  const exact = parcels.find((p) => p.id.toLocaleLowerCase("en-GB") === q);
  if (exact) return assessmentPath(exact.id);

  const matches = parcels.filter((p) => matchesSearch(p, q));
  if (matches.length === 1) return assessmentPath(matches[0]!.id);

  // Several matches, or none: the register filtered by the text, which lists
  // them or shows its empty state.
  return `/land?${serialiseFilters({ ...EMPTY_FILTERS, q: kept })}`;
}

function assessmentPath(id: string): string {
  return `/assessment/${encodeURIComponent(id)}`;
}
