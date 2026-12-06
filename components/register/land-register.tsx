"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";
import { ButtonLink, Card, EmptyState, chipClass } from "@/components/ui";
import { applyFilters, parseFilters, REVIEW_FILTER_LABELS } from "@/lib/filters";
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
  // The review filter (ticket 29) has no control in the filter bar, so its
  // chip carries a link that removes it and keeps everything else.
  const withoutReview = new URLSearchParams(searchParams.toString());
  withoutReview.delete("review");
  const withoutReviewQuery = withoutReview.toString();
  const reviewChip = filters.review ? `Review: ${REVIEW_FILTER_LABELS[filters.review]}` : null;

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
        <ul aria-label="Active filters" className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <li key={chip} className={chipClass(true)}>
              {chip}
              {chip === reviewChip && (
                <Link
                  href={withoutReviewQuery ? `/land?${withoutReviewQuery}` : "/land"}
                  scroll={false}
                  aria-label={`Remove filter: ${REVIEW_FILTER_LABELS[filters.review!]}`}
                  className="-mr-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded-full text-teal-ink no-underline hover:bg-teal-soft"
                >
                  <span aria-hidden="true">×</span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}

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
            action={<ButtonLink href="/land">Clear all filters</ButtonLink>}
          >
            {emptyStateText(parcels.length, chips.length)}
          </EmptyState>
        )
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
