"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";
import { ButtonLink, Card } from "@/components/ui";
import { applyFilters, parseFilters } from "@/lib/filters";
import {
  PARCEL_PARAM,
  activeFilterLabels,
  emptyStateText,
  selectParcel,
  type RegisterParcel,
} from "@/lib/register";
import { FilterBar } from "./filter-bar";
import { ParcelDetail } from "./parcel-detail";
import { ParcelTable } from "./parcel-table";

interface Props {
  parcels: readonly RegisterParcel[];
  states: readonly string[];
  ministries: readonly string[];
}

/**
 * The land register's filtered content (ticket 15). Reads the filters and the
 * selected parcel from the URL, so it must sit inside a `<Suspense>` boundary.
 * With no parcel in the URL, or one the filters hide, the first parcel shown
 * is selected.
 */
export function LandRegister({ parcels, states, ministries }: Props) {
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const shown = useMemo(() => applyFilters(parcels, filters), [parcels, filters]);
  const requestedId = searchParams.get(PARCEL_PARAM);
  const selected = selectParcel(shown, requestedId);
  const chips = activeFilterLabels(filters);

  // After a parcel ID is activated, move focus to the detail panel's heading,
  // which on narrow screens sits below the table.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusPending = useRef<string | null>(null);
  useEffect(() => {
    if (selected && focusPending.current === selected.id) {
      focusPending.current = null;
      headingRef.current?.focus();
    }
  }, [selected]);

  let countText = `Showing ${shown.length} of ${parcels.length} parcels`;
  if (filters.q !== "") countText += ` matching “${filters.q}”`;

  return (
    <>
      <FilterBar
        idPrefix="r"
        filters={filters}
        states={states}
        ministries={ministries}
        withSearch
        countText={countText}
        keepParams={{ [PARCEL_PARAM]: requestedId }}
      />

      {chips.length > 0 && (
        <ul aria-label="Active filters" className="flex flex-wrap gap-2 text-[13px]">
          {chips.map((chip) => (
            <li key={chip} className="rounded-full bg-teal-soft px-3 py-1.5 font-semibold text-teal-ink">
              {chip}
            </li>
          ))}
        </ul>
      )}

      {selected === null ? (
        <Card
          aria-labelledby="empty-h"
          className="flex flex-col items-center gap-3.5 px-6 py-14 text-center"
        >
          <svg
            aria-hidden="true"
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-subtle"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4.2-4.2" />
            <path d="M8 11h6" />
          </svg>
          {parcels.length === 0 ? (
            // The register itself is empty (for example, before a seed): no filter to clear.
            <>
              <h2 id="empty-h" className="text-xl font-bold text-navy">
                No parcels in the register
              </h2>
              <p className="max-w-[520px] text-[15px] text-body">
                The database holds no synthetic parcels. Load the demonstration data to see the register.
              </p>
            </>
          ) : (
            <>
              <h2 id="empty-h" className="text-xl font-bold text-navy">
                No parcels match these filters
              </h2>
              <p className="max-w-[520px] text-[15px] text-body">{emptyStateText(parcels.length, chips.length)}</p>
              <ButtonLink href="/land">Clear all filters</ButtonLink>
            </>
          )}
        </Card>
      ) : (
        <div className="flex flex-wrap items-start gap-6">
          <Card aria-label="Parcel list" className="min-w-0 flex-[999_1_560px] overflow-hidden">
            <ParcelTable
              rows={shown}
              totalParcels={parcels.length}
              filters={filters}
              selectedId={selected.id}
              onSelect={(id) => {
                // Already selected: the URL will not change, so focus now.
                if (id === selected.id) headingRef.current?.focus();
                else focusPending.current = id;
              }}
            />
          </Card>
          <ParcelDetail parcel={selected} headingRef={headingRef} />
        </div>
      )}
    </>
  );
}
