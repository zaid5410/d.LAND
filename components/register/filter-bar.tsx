"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Select } from "@/components/ui";
import { UTILISATIONS, normaliseUtilisations, serialiseFilters, type ParcelFilters } from "@/lib/filters";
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
  /** The drop-downs to show, in this order. All three unless set (the state summary shows the ministry only). */
  fields?: readonly FilterField[];
  /** For example "Showing 4 of 12 parcels". Announced politely when it changes. */
  countText: string;
  /**
   * "card" (default) draws the bar as a card; "plain" leaves it unframed, as
   * in the Overview's header (ticket 29), and takes its display (`flex`, or
   * `hidden sm:flex`) from `className`.
   */
  variant?: "card" | "plain";
  /** The form's ID, for a button that shows and hides it. */
  id?: string;
  /** Extra classes on the form, for example to hide it on small screens. */
  className?: string;
}

export type FilterField = "state" | "ministry" | "utilisation";
const ALL_FIELDS: readonly FilterField[] = ["state", "ministry", "utilisation"];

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
  fields = ALL_FIELDS,
  countText,
  variant = "card",
  id,
  className = "",
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const update = (next: Partial<ParcelFilters>) => {
    const query = serialiseFilters({ ...filters, ...next });
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const active = Boolean(serialiseFilters(filters));
  // The register's chips can choose several utilisations (ticket 30); a link
  // from there shows them here as one extra choice, so the control shows what
  // is applied.
  const utilisationValue = filters.utilisation.join(",");
  // In the Overview's header (ticket 32, artboard 1) the drop-downs keep a
  // compact width, in a row of their own with the count below, so the filters
  // fit beside the heading at 1280 px instead of wrapping under it.
  const plain = variant === "plain";
  const fieldClass = plain ? "sm:w-[168px] sm:flex-none" : "flex-[1_1_180px]";

  return (
    <form
      id={id}
      role="search"
      aria-label="Filter parcels"
      onSubmit={(event) => event.preventDefault()}
      className={`${
        variant === "card"
          ? "flex flex-wrap items-end gap-4 rounded-card border border-line bg-white px-5 py-4 shadow-card"
          : "flex-col gap-3 sm:gap-2"
      } ${className}`}
    >
      {/* "contents" keeps the card's single wrapping row; in the Overview's
          header the drop-downs form their own row, with the count below. */}
      <div className={plain ? "contents sm:flex sm:items-end sm:gap-3" : "contents"}>
        {fields.includes("state") && (
          <Select
            id={`${idPrefix}-state`}
            label="State"
            className={fieldClass}
            active={filters.state !== null}
            value={filters.state ?? ""}
            onChange={(event) => update({ state: event.target.value || null })}
          >
            <option value="">All states</option>
            {withCurrent(states, filters.state).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        )}
        {fields.includes("ministry") && (
          <Select
            id={`${idPrefix}-ministry`}
            label="Ministry"
            className={fieldClass}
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
        )}
        {fields.includes("utilisation") && (
          <Select
            id={`${idPrefix}-util`}
            label="Observed utilisation"
            className={fieldClass}
            active={filters.utilisation.length > 0}
            value={utilisationValue}
            onChange={(event) =>
              update({ utilisation: normaliseUtilisations(event.target.value.split(",") as Utilisation[]) })
            }
          >
            <option value="">All</option>
            {UTILISATIONS.map((u) => (
              <option key={u} value={u}>
                {UTILISATION_LABELS[u]}
              </option>
            ))}
            {filters.utilisation.length > 1 && (
              <option value={utilisationValue}>
                {filters.utilisation.map((u) => UTILISATION_LABELS[u]).join(" or ")}
              </option>
            )}
          </Select>
        )}
      </div>
      <div className={`flex items-center gap-4 ${plain ? "" : "min-h-11"}`}>
        <span role="status" className="text-sm text-muted">
          {countText}
        </span>
        {active && (
          <Link href={pathname} scroll={false} className="text-sm font-semibold">
            Clear filters
          </Link>
        )}
      </div>
    </form>
  );
}
