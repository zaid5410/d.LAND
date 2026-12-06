"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FilterChip, SearchField, Select, UtilisationIcon, chipClass } from "@/components/ui";
import {
  EMPTY_FILTERS,
  PATHWAY_FILTERS,
  REVIEW_FILTER_LABELS,
  hasActiveFilters,
  toggleUtilisation,
  type ParcelFilters,
  type ParcelSort,
} from "@/lib/filters";
import { formatHectares } from "@/lib/format";
import { OUTCOME_LABELS, UTILISATION_LABELS } from "@/lib/overview";
import { activeFilterLabels, registerHref, type utilisationCounts } from "@/lib/register";
import type { Outcome } from "@/lib/types";

interface Props {
  filters: ParcelFilters;
  sort: ParcelSort;
  /** The parcel named in the URL, kept when a filter changes. */
  parcelId: string | null;
  states: readonly string[];
  ministries: readonly string[];
  /** Each utilisation chip's count (`utilisationCounts`). */
  counts: ReturnType<typeof utilisationCounts>;
  shownCount: number;
  shownAreaHa: number;
  totalCount: number;
}

/** Keeps a value that is in the URL but not in the data selectable, so the control shows what is applied. */
function withCurrent(values: readonly string[], current: string | null): readonly string[] {
  return current !== null && !values.includes(current) ? [...values, current] : values;
}

/**
 * The land register's search and filters (ticket 30; artboard 4): live
 * search; State, Ministry and Suggested pathway drop-downs; utilisation chips
 * with their counts, any number of which can be chosen; and the status line
 * with "Clear all filters". Every change replaces the URL (D3), keeping the
 * sort and the selected parcel. Below 640 px the drop-downs and chips fold
 * behind a "Filters" button that says how many are applied.
 */
export function RegisterFilters({
  filters,
  sort,
  parcelId,
  states,
  ministries,
  counts,
  shownCount,
  shownAreaHa,
  totalCount,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // The search box keeps its own text while typing, and follows the URL when
  // it changes from elsewhere (back button, "Clear all filters").
  const [q, setQ] = useState(filters.q);
  const [urlQ, setUrlQ] = useState(filters.q);
  if (urlQ !== filters.q) {
    setUrlQ(filters.q);
    setQ(filters.q);
  }

  const update = (next: Partial<ParcelFilters>) => {
    router.replace(registerHref({ ...filters, ...next }, parcelId, sort), { scroll: false });
  };
  // The folded filters: everything but the search, which stays in view.
  const folded = activeFilterLabels({ ...filters, q: "" }).length;

  return (
    <section
      aria-label="Search and filters"
      className="flex flex-col gap-3.5 rounded-panel border border-line bg-white p-4 shadow-card sm:p-5"
    >
      <form
        role="search"
        aria-label="Filter parcels"
        onSubmit={(event) => event.preventDefault()}
        className="flex flex-wrap items-end gap-3"
      >
          <SearchField
            id="r-q"
            label="Search by ID, district or ministry"
            className="flex-[2_1_260px]"
            active={filters.q !== ""}
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              update({ q: event.target.value });
            }}
            placeholder="e.g. Petaling, KPM or DL-SEL"
          />
          <button
            type="button"
            aria-expanded={open}
            aria-controls="register-filter-controls"
            onClick={() => setOpen(!open)}
            className="flex min-h-11 w-full items-center justify-between rounded-control border border-field bg-white px-3.5 text-[15px] font-semibold text-navy-700 sm:hidden"
          >
            Filters · {folded === 0 ? "none applied" : `${folded} applied`}
            <span aria-hidden="true">{open ? "▴" : "▾"}</span>
          </button>
          <div
            id="register-filter-controls"
            className={`${open ? "flex" : "hidden"} w-full flex-col gap-3.5 sm:contents`}
          >
            <Select
              id="r-state"
              label="State or territory"
              className="sm:flex-[1_1_170px]"
              active={filters.state !== null}
              value={filters.state ?? ""}
              onChange={(event) => update({ state: event.target.value || null })}
            >
              <option value="">All states and territories</option>
              {withCurrent(states, filters.state).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
            <Select
              id="r-ministry"
              label="Ministry"
              className="sm:flex-[1_1_150px]"
              active={filters.ministry !== null}
              value={filters.ministry ?? ""}
              onChange={(event) => update({ ministry: event.target.value || null })}
            >
              <option value="">All ministries</option>
              {withCurrent(ministries, filters.ministry).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
            <Select
              id="r-pathway"
              label="Suggested pathway"
              className="sm:flex-[1_1_170px]"
              active={filters.pathway !== null}
              value={filters.pathway ?? ""}
              onChange={(event) => update({ pathway: (event.target.value || null) as Outcome | null })}
            >
              <option value="">Any</option>
              {PATHWAY_FILTERS.map((p) => (
                <option key={p} value={p}>
                  {OUTCOME_LABELS[p]}
                </option>
              ))}
            </Select>
            <fieldset className="flex w-full flex-wrap items-center gap-2">
              <legend className="float-left mr-3 text-[13px] font-semibold text-body">Utilisation</legend>
              {counts.map(({ utilisation, count }) => {
                const selected = filters.utilisation.includes(utilisation);
                return (
                  <FilterChip
                    key={utilisation}
                    selected={selected}
                    count={count}
                    aria-label={`${UTILISATION_LABELS[utilisation]}, ${count} ${count === 1 ? "parcel" : "parcels"}`}
                    onClick={() => update({ utilisation: toggleUtilisation(filters.utilisation, utilisation) })}
                    className="min-h-10"
                    label={
                      <>
                        <UtilisationIcon utilisation={utilisation} />
                        {UTILISATION_LABELS[utilisation]}
                      </>
                    }
                  />
                );
              })}
            </fieldset>
          </div>
      </form>

      {filters.review && (
        // The review filter (ticket 29) has no control here, so its chip
        // carries a link that removes it and keeps everything else.
        <ul aria-label="Active filters" className="flex flex-wrap gap-2">
          <li className={chipClass(true)}>
            Review: {REVIEW_FILTER_LABELS[filters.review]}
            <Link
              href={registerHref({ ...filters, review: null }, parcelId, sort)}
              scroll={false}
              aria-label={`Remove filter: ${REVIEW_FILTER_LABELS[filters.review]}`}
              className="-mr-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded-full text-teal-ink no-underline hover:bg-teal-soft"
            >
              <span aria-hidden="true">×</span>
            </Link>
          </li>
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3">
        <p role="status" className="text-[15px] tabular-nums">
          Showing <strong>{shownCount}</strong> of {totalCount} parcels · <strong>{formatHectares(shownAreaHa)}</strong>
        </p>
        {hasActiveFilters(filters) && (
          <Link
            href={registerHref(EMPTY_FILTERS, parcelId, sort)}
            scroll={false}
            className="inline-flex min-h-10 items-center text-sm font-semibold"
          >
            Clear all filters
          </Link>
        )}
      </div>
    </section>
  );
}
