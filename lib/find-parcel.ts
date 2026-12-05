import { SEARCH_MAX, serialiseFilters, EMPTY_FILTERS } from "./filters";
import type { Parcel } from "./types";

// "Find a parcel" in the top bar (ticket 27, D23; ARCHITECTURE.md §10.2).
//
// The search form sends the text to /find, which loads the parcels and
// redirects to the address this module works out. Pure, so it is unit-tested.
//
// A parcel matches when the text is part of its ID, district or ministry code
// (ignoring case), which is what the land register's own search matches, or
// when the text is its state's full name. That keeps the register's result the
// same as the parcels found here:
// - exactly one match: that parcel's assessment page;
// - the text is a state's name: the register filtered to that state;
// - otherwise (several matches, or none): the register filtered by the text,
//   which shows its "no parcels match" message when nothing matches.
// An exact parcel ID always goes to that parcel, even if it is also part of
// other IDs.

/** The parcel fields the search looks at. */
export type FindableParcel = Pick<Parcel, "id" | "state" | "district" | "ministry">;

const LOCALE = "en-GB";

function fold(value: string): string {
  return value.toLocaleLowerCase(LOCALE);
}

/** The search text as the register keeps it: trimmed and at most SEARCH_MAX characters. */
export function normaliseFindText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return Array.from(raw.trim()).slice(0, SEARCH_MAX).join("").trim();
}

/** The parcels that `text` finds, in their original order. Empty text finds none. */
export function findParcels<T extends FindableParcel>(parcels: readonly T[], text: string): T[] {
  const q = fold(normaliseFindText(text));
  if (q === "") return [];
  return parcels.filter(
    (p) => fold(p.state) === q || [p.id, p.district, p.ministry].some((field) => fold(field).includes(q)),
  );
}

function registerHref(filters: Partial<typeof EMPTY_FILTERS>): string {
  const query = serialiseFilters({ ...EMPTY_FILTERS, ...filters });
  return query === "" ? "/land" : `/land?${query}`;
}

/** Where "Find a parcel" goes for `raw`, the text as typed. Always a path on this site. */
export function findParcelHref(parcels: readonly FindableParcel[], raw: unknown): string {
  const text = normaliseFindText(raw);
  if (text === "") return "/land";
  const q = fold(text);

  const exact = parcels.find((p) => fold(p.id) === q);
  if (exact) return `/assessment/${encodeURIComponent(exact.id)}`;

  const matches = findParcels(parcels, text);
  const [only] = matches;
  if (matches.length === 1 && only) return `/assessment/${encodeURIComponent(only.id)}`;

  const state = parcels.find((p) => fold(p.state) === q)?.state;
  if (state !== undefined) return registerHref({ state });

  return registerHref({ q: text });
}
