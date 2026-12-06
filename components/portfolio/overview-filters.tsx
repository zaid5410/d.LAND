"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { FilterBar } from "@/components/register/filter-bar";
import { applyFilters, parseFilters, type FilterableParcel } from "@/lib/filters";
import { activeFilterLabels } from "@/lib/register";

interface Props {
  parcels: readonly FilterableParcel[];
  states: readonly string[];
  ministries: readonly string[];
}

/**
 * The Overview's filters (ticket 29; artboards 1 and 2): State, Ministry and
 * Utilisation beside the page heading from 640 px, and behind a "Filters"
 * button below it. The filters live in the URL (D3); a `?q=` search from a link
 * still applies, and "Clear filters" removes it. Must sit inside `<Suspense>`.
 */
export function OverviewFilters({ parcels, states, ministries }: Props) {
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const shown = useMemo(() => applyFilters(parcels, filters).length, [parcels, filters]);
  const [open, setOpen] = useState(false);
  const applied = activeFilterLabels(filters).length;

  let countText = `Showing ${shown} of ${parcels.length} parcels`;
  if (filters.q !== "") countText += ` matching “${filters.q}”`;

  return (
    <div className="flex w-full flex-col gap-3 sm:w-auto">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="overview-filters"
        onClick={() => setOpen(!open)}
        className="flex min-h-11 items-center justify-between rounded-control border border-field bg-white px-3.5 text-[15px] font-semibold text-navy-700 sm:hidden"
      >
        Filters · {applied === 0 ? "none applied" : `${applied} applied`}
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      <FilterBar
        id="overview-filters"
        idPrefix="f"
        variant="plain"
        className={`${open ? "flex" : "hidden"} rounded-card border border-line bg-white p-3.5 max-sm:flex-col max-sm:items-stretch sm:flex sm:border-0 sm:bg-transparent sm:p-0`}
        filters={filters}
        states={states}
        ministries={ministries}
        countText={countText}
      />
    </div>
  );
}
