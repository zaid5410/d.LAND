"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { FilterBar } from "@/components/register/filter-bar";
import { Card } from "@/components/ui";
import { applyFilters, hasActiveFilters, parseFilters } from "@/lib/filters";
import { sortRisks, type OverviewParcel } from "@/lib/overview";
import { summariseRows } from "@/lib/portfolio";
import { MetricTiles } from "./metric-tiles";
import { PathwayBreakdown } from "./pathway-breakdown";
import { RiskFlags } from "./risk-flags";
import { SchematicMap } from "./schematic-map";

interface Props {
  parcels: readonly OverviewParcel[];
  states: readonly string[];
  ministries: readonly string[];
}

/**
 * The Overview's filtered content (ticket 14). Reads the filters from the URL,
 * so it must sit inside a `<Suspense>` boundary. The tiles, map, breakdown and
 * risk flags all come from the same filtered list.
 */
export function OverviewDashboard({ parcels, states, ministries }: Props) {
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const shown = useMemo(() => applyFilters(parcels, filters), [parcels, filters]);
  const summary = useMemo(() => summariseRows(shown), [shown]);
  const risks = useMemo(() => sortRisks(shown), [shown]);
  const places = useMemo(() => new Map(parcels.map((p) => [p.id, `${p.district}, ${p.state}`])), [parcels]);

  let countText = `Showing ${shown.length} of ${parcels.length} parcels`;
  if (filters.q !== "") countText += ` matching “${filters.q}”`;

  return (
    <>
      <FilterBar idPrefix="f" filters={filters} states={states} ministries={ministries} countText={countText} />

      {shown.length === 0 && hasActiveFilters(filters) && (
        <p className="rounded-[10px] border border-line bg-white px-5 py-4 text-[15px] text-body">
          No parcels match these filters —{" "}
          <Link href="/" scroll={false} className="font-semibold">
            clear filters
          </Link>
          .
        </p>
      )}

      <MetricTiles summary={summary} totalParcels={parcels.length} />

      <div className="flex flex-wrap gap-6">
        <Card aria-labelledby="map-h" className="flex min-w-0 flex-[3_1_520px] flex-col gap-3 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="map-h" className="text-lg font-bold text-navy">
              Schematic location preview
            </h2>
            <span className="text-xs text-subtle">Not to scale</span>
          </div>
          <SchematicMap parcels={shown} />
        </Card>

        <PathwayBreakdown summary={summary} />
      </div>

      <RiskFlags items={risks} places={places} />
    </>
  );
}
