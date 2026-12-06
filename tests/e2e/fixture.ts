import parcelsJson from "@/data/parcels.json";
import { applyFilters, EMPTY_FILTERS, type ParcelFilters } from "@/lib/filters";
import { buildOverviewParcels, distinctValues, keyFigures, nextSteps, pathwayBars, utilisationRows } from "@/lib/overview";
import { summariseRows } from "@/lib/portfolio";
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

/** Parcel IDs in the order the database lists them: byte order (§9.5). */
export const PARCEL_IDS_BY_ID: readonly string[] = PARCELS.map((p) => p.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** Number of parcels that match `filters`. */
export function countMatching(filters: Partial<ParcelFilters>): number {
  return applyFilters(PARCELS, { ...EMPTY_FILTERS, ...filters }).length;
}

/** States in the order the filter lists them. */
export const FILTER_STATES: readonly string[] = distinctValues(PARCELS, "state");

/**
 * What the Overview should show for `filters`. The open next steps are
 * counted from default action rows: a saved row always names a next action
 * too (validation requires one), so the action tracker's tests, which save
 * rows at the same time, never change that count.
 */
export function overviewExpected(filters: Partial<ParcelFilters> = {}) {
  const all = { ...EMPTY_FILTERS, ...filters };
  const shown = applyFilters(buildOverviewParcels(PARCELS), all);
  const summary = summariseRows(shown);
  return {
    shown: shown.length,
    figures: keyFigures(summary),
    steps: nextSteps(shown, all),
    pathways: pathwayBars(summary),
    utilisation: utilisationRows(summary),
    placed: shown.filter((p) => p.location !== null).length,
    unplaced: shown.filter((p) => p.location === null).map((p) => p.id),
  };
}
