"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Field, inputCls } from "@/components/ui";
import { EMPTY_FILTERS, serialiseFilters, type ParcelFilters } from "@/lib/filters";
import { UTILISATION_LABELS } from "@/lib/overview";
import type { Utilisation } from "@/lib/types";

interface Props {
  /** Prefix for the controls' IDs, unique on the page. */
  idPrefix: string;
  /** The current filters, parsed from the URL by the caller. */
  filters: ParcelFilters;
  /** Drop-down choices, from the loaded data. */
  states: readonly string[];
  ministries: readonly string[];
  /** Shows the free-text search box (the land register). */
  withSearch?: boolean;
  /** The drop-downs to show, in this order. All three unless set (the state summary shows the ministry only). */
  fields?: readonly FilterField[];
  /** For example "Showing 4 of 12 parcels". Announced politely when it changes. */
  countText: string;
  /**
   * Other URL parameters to keep when a filter changes or is cleared, for
   * example the land register's selected parcel.
   */
  keepParams?: Readonly<Record<string, string | null>>;
}

/** Filters as a query string, followed by the kept parameters that are set. */
function buildQuery(filters: ParcelFilters, keepParams: Readonly<Record<string, string | null>> = {}): string {
  const params = new URLSearchParams(serialiseFilters(filters));
  for (const [key, value] of Object.entries(keepParams)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

export type FilterField = "state" | "ministry" | "utilisation";
const ALL_FIELDS: readonly FilterField[] = ["state", "ministry", "utilisation"];

const UTILISATIONS = Object.keys(UTILISATION_LABELS) as Utilisation[];

/** Keeps a value that is in the URL but not in the data selectable, so the control shows what is applied. */
function withCurrent(values: readonly string[], current: string | null): readonly string[] {
  return current !== null && !values.includes(current) ? [...values, current] : values;
}

/**
 * Filter controls held in URL search parameters (ARCHITECTURE.md §10.1).
 * Changing a control replaces the URL; the page reads the filters back from
 * the URL, so a filtered view can be linked to and survives a reload. Must be
 * rendered inside a `<Suspense>` boundary by a component using
 * `useSearchParams`.
 */
export function FilterBar({
  idPrefix,
  filters,
  states,
  ministries,
  withSearch,
  fields = ALL_FIELDS,
  countText,
  keepParams,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  // The search box keeps its own text while typing, and follows the URL when
  // it changes from elsewhere (back button, "Clear filters").
  const [q, setQ] = useState(filters.q);
  const [urlQ, setUrlQ] = useState(filters.q);
  if (urlQ !== filters.q) {
    setUrlQ(filters.q);
    setQ(filters.q);
  }

  const update = (next: Partial<ParcelFilters>) => {
    const query = buildQuery({ ...filters, ...next }, keepParams);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const cls = (active: boolean) => (active ? `${inputCls} border-teal` : inputCls);
  const active = Boolean(serialiseFilters(filters));
  const cleared = buildQuery(EMPTY_FILTERS, keepParams);

  return (
    <form
      role="search"
      aria-label="Filter parcels"
      onSubmit={(event) => event.preventDefault()}
      className="flex flex-wrap items-end gap-4 rounded-[10px] border border-line bg-white px-5 py-4"
    >
      {withSearch && (
        <Field id={`${idPrefix}-q`} label="Search by ID, district or ministry" className="flex-[2_1_260px]">
          <input
            id={`${idPrefix}-q`}
            type="search"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              update({ q: event.target.value });
            }}
            placeholder="e.g. Petaling or DL-SEL"
            className={cls(filters.q !== "")}
          />
        </Field>
      )}
      {fields.includes("state") && (
        <Field id={`${idPrefix}-state`} label="State" className="flex-[1_1_180px]">
          <select
            id={`${idPrefix}-state`}
            value={filters.state ?? ""}
            onChange={(event) => update({ state: event.target.value || null })}
            className={cls(filters.state !== null)}
          >
            <option value="">All states</option>
            {withCurrent(states, filters.state).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>
      )}
      {fields.includes("ministry") && (
        <Field id={`${idPrefix}-ministry`} label="Ministry" className="flex-[1_1_180px]">
          <select
            id={`${idPrefix}-ministry`}
            value={filters.ministry ?? ""}
            onChange={(event) => update({ ministry: event.target.value || null })}
            className={cls(filters.ministry !== null)}
          >
            <option value="">All ministries</option>
            {withCurrent(ministries, filters.ministry).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Field>
      )}
      {fields.includes("utilisation") && (
        <Field id={`${idPrefix}-util`} label="Observed utilisation" className="flex-[1_1_180px]">
          <select
            id={`${idPrefix}-util`}
            value={filters.utilisation ?? ""}
            onChange={(event) => update({ utilisation: (event.target.value || null) as Utilisation | null })}
            className={cls(filters.utilisation !== null)}
          >
            <option value="">All</option>
            {UTILISATIONS.map((u) => (
              <option key={u} value={u}>
                {UTILISATION_LABELS[u]}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="flex min-h-11 items-center gap-4">
        <span role="status" className="text-sm text-muted">
          {countText}
        </span>
        {active && (
          <Link href={cleared ? `${pathname}?${cleared}` : pathname} scroll={false} className="text-sm font-semibold">
            Clear filters
          </Link>
        )}
      </div>
    </form>
  );
}
