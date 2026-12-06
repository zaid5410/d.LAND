"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { StateMap } from "@/components/map/state-map";
import { FilterBar } from "@/components/register/filter-bar";
import { EmptyNote } from "@/components/ui";
import { activeFilterCount, applyFilters, hasActiveFilters, parseFilters, serialiseFilters } from "@/lib/filters";
import { nextSteps, type OverviewParcel } from "@/lib/overview";
import { summariseRows } from "@/lib/portfolio";
import { MetricTiles } from "./metric-tiles";
import { NextSteps } from "./next-steps";
import { PathwayBreakdown } from "./pathway-breakdown";
import { UtilisationByArea } from "./utilisation-by-area";

interface Props {
  parcels: readonly OverviewParcel[];
  states: readonly string[];
  ministries: readonly string[];
}

/**
 * The Overview's filtered content (tickets 14 and 29). Reads the filters from
 * the URL, so it must sit inside a `<Suspense>` boundary. The key figures,
 * next steps, state map (ticket 28), pathway bars and utilisation by area all
 * come from the same filtered list, so they always change together.
 */
export function OverviewDashboard({ parcels, states, ministries }: Props) {
  const searchParams = useSearchParams();
  // The review filter narrows the land register (the next steps link to it);
  // the Overview has no control for it, so it is not applied here.
  const filters = useMemo(() => ({ ...parseFilters(searchParams), review: null }), [searchParams]);
  const shown = useMemo(() => applyFilters(parcels, filters), [parcels, filters]);
  const summary = useMemo(() => summariseRows(shown), [shown]);
  const steps = useMemo(() => nextSteps(shown, filters), [shown, filters]);
  const query = serialiseFilters(filters);
  // Below 640 px the filters fold away behind a button (the Overview 360 artboard).
  const [filtersOpen, setFiltersOpen] = useState(false);
  const applied = activeFilterCount(filters);

  let countText = `Showing ${shown.length} of ${parcels.length} parcels`;
  if (filters.q !== "") countText += ` matching “${filters.q}”`;

  return (
    <>
      <button
        type="button"
        aria-expanded={filtersOpen}
        aria-controls="overview-filters"
        onClick={() => setFiltersOpen((open) => !open)}
        className="flex min-h-11 items-center justify-between rounded-control border border-field bg-white px-3.5 text-[15px] font-semibold text-navy-700 sm:hidden"
      >
        Filters · {applied === 0 ? "none applied" : `${applied} applied`}
        <span aria-hidden="true">{filtersOpen ? "▴" : "▾"}</span>
      </button>
      <div id="overview-filters" className={filtersOpen ? "" : "max-sm:hidden"}>
        <FilterBar idPrefix="f" filters={filters} states={states} ministries={ministries} countText={countText} />
      </div>

      {shown.length === 0 && hasActiveFilters(filters) && (
        <EmptyNote>
          No parcels match these filters —{" "}
          <Link href="/" scroll={false} className="font-semibold">
            clear filters
          </Link>
          .
        </EmptyNote>
      )}

      <MetricTiles summary={summary} />

      <NextSteps steps={steps} />

      <StateMap parcels={shown} filters={filters} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-5">
        <PathwayBreakdown summary={summary} registerHref={query ? `/land?${query}` : "/land"} />
        <UtilisationByArea summary={summary} />
      </div>

      <p className="text-[13px] leading-5 text-muted">
        Outputs are suggested for review, not decisions. Costs and values are indicative or modelled. Synthetic data only.
      </p>
    </>
  );
}
