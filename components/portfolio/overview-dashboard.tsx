"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { StateMap } from "@/components/map/state-map";
import { EmptyNote } from "@/components/ui";
import { applyFilters, hasActiveFilters, parseFilters, serialiseFilters } from "@/lib/filters";
import { nextSteps, overviewFigures, type OverviewParcel } from "@/lib/overview";
import { KeyFigures } from "./key-figures";
import { NextSteps } from "./next-steps";
import { PathwayBreakdown } from "./pathway-breakdown";
import { UtilisationByArea } from "./utilisation-by-area";

/**
 * The Overview's filtered content (tickets 14 and 29; artboards 1 and 2).
 * Reads the filters from the URL, so it must sit inside a `<Suspense>`
 * boundary. The key figures, next steps, state map (ticket 28), suggested
 * pathways and utilisation by area all come from the same filtered list, so
 * they always change together.
 */
export function OverviewDashboard({ parcels }: { parcels: readonly OverviewParcel[] }) {
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const shown = useMemo(() => applyFilters(parcels, filters), [parcels, filters]);
  const figures = useMemo(() => overviewFigures(shown), [shown]);
  const steps = useMemo(() => nextSteps(shown, filters), [shown, filters]);
  const query = serialiseFilters(filters);

  return (
    <>
      {shown.length === 0 && hasActiveFilters(filters) && (
        <EmptyNote>
          No parcels match these filters —{" "}
          <Link href="/" scroll={false} className="font-semibold">
            clear filters
          </Link>
          .
        </EmptyNote>
      )}

      <KeyFigures figures={figures} />

      <NextSteps steps={steps} />

      <StateMap parcels={shown} filters={filters} />

      <div className="grid grid-cols-1 gap-5 md:grid-cols-[repeat(auto-fit,minmax(320px,1fr))]">
        <PathwayBreakdown summary={figures.summary} registerHref={query ? `/land?${query}` : "/land"} />
        <UtilisationByArea rows={shown} />
      </div>

      <p className="text-[13px] leading-5 text-muted">
        Outputs are suggested for review, not decisions. Costs and values are indicative / modelled. Synthetic data
        only.
      </p>
    </>
  );
}
