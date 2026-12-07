import parcelsJson from "@/data/parcels.json";
import { applyFilters, EMPTY_FILTERS, type ParcelFilters } from "@/lib/filters";
import { buildOverviewParcels, distinctValues, keyFigures, nextSteps, overviewFigures, utilisationByArea } from "@/lib/overview";
import { formatHectares } from "@/lib/format";
import { buildRegisterParcels, totalAreaHa, type RegisterParcel } from "@/lib/register";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";

// Expected figures for the journey tests (ticket 23). The test database is
// seeded from data/parcels.json, so the tests read the same file and count
// from it, rather than hard-coding the number of parcels. Figures shown on the
// Overview come from the same pure functions the page uses; their exact values
// are pinned by the unit tests (tests/overview.test.ts, tests/portfolio.test.ts).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");

export const PARCELS: readonly Parcel[] = validation.data;
export const PARCEL_COUNT = PARCELS.length;
/** The estimated lots among them (ticket 36). */
export const ESTIMATED_COUNT = PARCELS.filter((p) => p.estimateOf !== undefined).length;

/** Parcel IDs in the order the database lists them: byte order (§9.5). */
export const PARCEL_IDS_BY_ID: readonly string[] = PARCELS.map((p) => p.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** Number of parcels that match `filters`. */
export function countMatching(filters: Partial<ParcelFilters>): number {
  return applyFilters(PARCELS, { ...EMPTY_FILTERS, ...filters }).length;
}

/** States in the order the filter lists them. */
export const FILTER_STATES: readonly string[] = distinctValues(PARCELS, "state");

/**
 * What the Overview should show for `filters` (tickets 14 and 29). The action
 * tracker's saved rows are not read here: every tracker row has a next action
 * (validation requires one), so saved edits never change the counts.
 */
export function overviewExpected(filters: Partial<ParcelFilters> = {}) {
  const all = { ...EMPTY_FILTERS, ...filters };
  const shown = applyFilters(buildOverviewParcels(PARCELS), all);
  const figures = overviewFigures(shown);
  return {
    shown: shown.length,
    figures: keyFigures(figures),
    summary: figures.summary,
    steps: nextSteps(shown, all),
    utilisation: utilisationByArea(shown),
    placed: shown.filter((p) => p.location !== null).length,
    // Synthetic parcels without a location are named; estimated lots are counted (ticket 36).
    unplaced: shown.filter((p) => p.location === null && !p.estimated).map((p) => p.id),
    unplacedEstimated: shown.filter((p) => p.location === null && p.estimated).length,
  };
}

/** The register's rows, as the page builds them (ticket 30): with each parcel's outcome and flags from the engine. */
export const REGISTER: readonly RegisterParcel[] = buildRegisterParcels(PARCELS);

/** The register's status line for `filters` (ticket 30): "Showing N of 109 parcels · X ha". */
export function registerStatus(filters: Partial<ParcelFilters> = {}): string {
  const shown = applyFilters(REGISTER, { ...EMPTY_FILTERS, ...filters });
  return `Showing ${shown.length} of ${PARCEL_COUNT} parcels · ${formatHectares(totalAreaHa(shown))}`;
}
