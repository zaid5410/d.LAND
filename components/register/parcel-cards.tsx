"use client";

import { useRouter } from "next/navigation";
import { Select } from "@/components/ui";
import { SORT_KEYS, type ParcelSort, type SortDir, type SortKey } from "@/lib/filters";
import { formatHectares } from "@/lib/format";
import { registerHref, sortText } from "@/lib/register";
import { PathwayCell, SelectLink, UtilisationPill, type ParcelListProps } from "./parcel-table";
import { EstimatePill } from "./estimate-pill";

const DIRS: readonly SortDir[] = ["asc", "desc"];

/**
 * The register's parcels as cards, below 640 px (ticket 30; artboard 4 at
 * 360 px). Each card has the same information as a table row, and its parcel
 * ID selects the parcel in the same way. The column headers are not shown on a
 * phone, so a "Sort by" menu above the cards sorts them, through the same URL
 * parameters.
 */
export function ParcelCards({ rows, filters, sort, selectedId, requestedId, onSelect }: ParcelListProps) {
  const router = useRouter();
  return (
    <section aria-label="Parcels" className="flex flex-col gap-3">
      <Select
        id="r-sort"
        label="Sort by"
        value={`${sort.key}:${sort.dir}`}
        onChange={(event) => {
          const [key, dir] = event.target.value.split(":") as [SortKey, SortDir];
          router.replace(registerHref(filters, requestedId, { key, dir }), { scroll: false });
        }}
      >
        {SORT_KEYS.flatMap((key) =>
          DIRS.map((dir) => {
            const option: ParcelSort = { key, dir };
            return (
              <option key={`${key}:${dir}`} value={`${key}:${dir}`}>
                {sortText(option)}
              </option>
            );
          }),
        )}
      </Select>
      <ul aria-label="Parcel cards" className="flex flex-col gap-2.5">
        {rows.map((p) => {
          const selected = p.id === selectedId;
          return (
            <li
              key={p.id}
              className={`flex flex-col gap-2 rounded-card border p-3.5 text-sm ${
                selected ? "border-teal bg-teal-wash shadow-[inset_3px_0_0_var(--color-teal)]" : "border-line bg-white shadow-card"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex flex-col items-start gap-1 text-[15px]">
                  <SelectLink parcel={p} filters={filters} sort={sort} selected={selected} onSelect={onSelect} />
                  {p.estimateOf !== null && <EstimatePill />}
                </span>
                <UtilisationPill utilisation={p.utilisation} />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="text-xs font-semibold text-muted">District</dt>
                <dd>
                  {p.district}, {p.state}
                </dd>
                <dt className="text-xs font-semibold text-muted">Ministry</dt>
                <dd>{p.ministry}</dd>
                <dt className="text-xs font-semibold text-muted">Area</dt>
                <dd className="tabular-nums">{formatHectares(p.areaHa)}</dd>
                <dt className="text-xs font-semibold text-muted">Suggested pathway</dt>
                <dd>
                  <PathwayCell parcel={p} />
                </dd>
              </dl>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
