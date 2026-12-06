"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";
import { ButtonLink, Card, EmptyState } from "@/components/ui";
import { applyFilters, EMPTY_FILTERS, parseFilters, parseSort, sortParcels } from "@/lib/filters";
import {
  PARCEL_PARAM,
  activeFilterLabels,
  emptyStateText,
  registerHref,
  selectParcel,
  totalAreaHa,
  utilisationCounts,
  type RegisterParcel,
} from "@/lib/register";
import { ParcelCards } from "./parcel-cards";
import { ParcelDetail } from "./parcel-detail";
import { ParcelTable } from "./parcel-table";
import { RegisterFilters } from "./register-filters";

interface Props {
  parcels: readonly RegisterParcel[];
  states: readonly string[];
  ministries: readonly string[];
}

/**
 * The land register's filtered, sorted content (tickets 15 and 30). Reads the
 * filters, the sort and the selected parcel from the URL (D3), so it must sit
 * inside a `<Suspense>` boundary. With no parcel in the URL, or one the
 * filters hide, the first parcel shown is selected. From 640 px the parcels
 * are a sortable table; below it, cards with a "Sort by" menu.
 */
export function LandRegister({ parcels, states, ministries }: Props) {
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const sort = useMemo(() => parseSort(searchParams), [searchParams]);
  const shown = useMemo(() => sortParcels(applyFilters(parcels, filters), sort), [parcels, filters, sort]);
  const counts = useMemo(() => utilisationCounts(parcels, filters), [parcels, filters]);
  const requestedId = searchParams.get(PARCEL_PARAM);
  const selected = selectParcel(shown, requestedId);

  // After a parcel ID is activated, move focus to the detail panel's heading,
  // which on narrow screens sits below the list.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusPending = useRef<string | null>(null);
  useEffect(() => {
    if (selected && focusPending.current === selected.id) {
      focusPending.current = null;
      headingRef.current?.focus();
    }
  }, [selected]);

  const onSelect = (id: string) => {
    // Already selected: the URL will not change, so focus now.
    if (id === selected?.id) headingRef.current?.focus();
    else focusPending.current = id;
  };
  const listProps = {
    rows: shown,
    totalParcels: parcels.length,
    filters,
    sort,
    selectedId: selected?.id ?? null,
    requestedId,
    onSelect,
  };

  return (
    <>
      <RegisterFilters
        filters={filters}
        sort={sort}
        parcelId={requestedId}
        states={states}
        ministries={ministries}
        counts={counts}
        shownCount={shown.length}
        shownAreaHa={totalAreaHa(shown)}
        totalCount={parcels.length}
      />

      {selected === null ? (
        parcels.length === 0 ? (
          // The register itself is empty (for example, before a seed): no filter to clear.
          <EmptyState id="empty-h" title="No parcels in the register">
            The database holds no synthetic parcels. Load the demonstration data to see the register.
          </EmptyState>
        ) : (
          <EmptyState
            id="empty-h"
            title="No parcels match these filters"
            action={<ButtonLink href={registerHref(EMPTY_FILTERS, null, sort)}>Clear all filters</ButtonLink>}
          >
            {emptyStateText(parcels.length, activeFilterLabels(filters).length)}
          </EmptyState>
        )
      ) : (
        <div className="flex flex-wrap items-start gap-5">
          <Card aria-label="Parcel list" className="hidden min-w-0 flex-[999_1_520px] overflow-hidden sm:block">
            <ParcelTable {...listProps} />
          </Card>
          <div className="w-full min-w-0 sm:hidden">
            <ParcelCards {...listProps} />
          </div>
          <ParcelDetail parcel={selected} headingRef={headingRef} />
        </div>
      )}
    </>
  );
}
