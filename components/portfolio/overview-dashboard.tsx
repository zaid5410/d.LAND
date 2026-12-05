"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { FilterBar } from "@/components/register/filter-bar";
import { EmptyNote } from "@/components/ui";
import { applyFilters, hasActiveFilters, parseFilters } from "@/lib/filters";
import { sortRisks, type OverviewParcel } from "@/lib/overview";
import { formatHectares } from "@/lib/format";
import { summariseRows } from "@/lib/portfolio";
import { summariseIdleByState } from "@/lib/states";
import { MetricTiles } from "./metric-tiles";
import { PathwayBreakdown } from "./pathway-breakdown";
import { RiskFlags } from "./risk-flags";
import { StateMap } from "@/components/map/state-map";

interface Props {
  parcels: readonly OverviewParcel[];
  states: readonly string[];
  ministries: readonly string[];
}

/**
 * The Overview's filtered content (ticket 14). Reads the filters from the URL,
 * so it must sit inside a `<Suspense>` boundary. The tiles, state map (ticket 28),
 * breakdown and risk flags all come from the same filtered list.
 */
export function OverviewDashboard({ parcels, states, ministries }: Props) {
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const shown = useMemo(() => applyFilters(parcels, filters), [parcels, filters]);
  const summary = useMemo(() => summariseRows(shown), [shown]);
  const idle = useMemo(() => summariseIdleByState(shown).total.combined, [shown]);
  const risks = useMemo(() => sortRisks(shown), [shown]);
  const places = useMemo(() => new Map(parcels.map((p) => [p.id, `${p.district}, ${p.state}`])), [parcels]);

  let countText = `Showing ${shown.length} of ${parcels.length} parcels`;
  if (filters.q !== "") countText += ` matching “${filters.q}”`;

  return (
    <>
      <FilterBar idPrefix="f" filters={filters} states={states} ministries={ministries} countText={countText} />

      {shown.length === 0 && hasActiveFilters(filters) && (
        <EmptyNote>
          No parcels match these filters —{" "}
          <Link href="/" scroll={false} className="font-semibold">
            clear filters
          </Link>
          .
        </EmptyNote>
      )}

      <MetricTiles summary={summary} totalParcels={parcels.length} />

      {/* Ticket 25: a tile opening the idle and underutilised land summary by state. */}
      <Link
        href={filters.ministry ? `/states?ministry=${encodeURIComponent(filters.ministry)}` : "/states"}
        data-testid="tile-by-state"
        className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-card border border-line bg-white p-[18px] no-underline shadow-card hover:border-teal"
      >
        <span className="text-[13px] font-semibold text-muted">Idle and underutilised land</span>
        <span className="text-2xl font-bold tracking-tight text-navy tabular-nums">{formatHectares(idle.ha)}</span>
        <span className="text-sm text-body">
          {idle.parcels} {idle.parcels === 1 ? "parcel" : "parcels"}
        </span>
        <span className="text-sm font-semibold text-teal sm:ml-auto">View by state</span>
      </Link>

      {/* Ticket 28: the interactive state map replaces the schematic map. */}
      <StateMap parcels={shown} filters={filters} />

      <PathwayBreakdown summary={summary} />

      <RiskFlags items={risks} places={places} />
    </>
  );
}
