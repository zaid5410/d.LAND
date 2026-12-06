import Link from "next/link";
import { PathwaySwatch, Pill, SortableHeader, TableScroll, UtilisationIcon, type Tone } from "@/components/ui";
import { nextSort, SORT_KEYS, type ParcelFilters, type ParcelSort, type SortKey } from "@/lib/filters";
import { formatHectaresNumber } from "@/lib/format";
import { OUTCOME_LABELS, UTILISATION_LABELS } from "@/lib/overview";
import { registerHref, SORT_LABELS, sortText, type RegisterParcel } from "@/lib/register";
import type { Utilisation } from "@/lib/types";
import { EstimatePill } from "./estimate-pill";

/** Pill colours by observed utilisation. Each pill also carries its label and shape. */
export const UTILISATION_TONE: Readonly<Record<Utilisation, Tone>> = {
  idle: "idle",
  underutilised: "underutilised",
  utilised: "utilised",
  unknown: "neutral",
};

/** A parcel's utilisation as a pill, with its marker shape and its label. */
export function UtilisationPill({ utilisation }: { utilisation: Utilisation }) {
  return (
    <Pill tone={UTILISATION_TONE[utilisation]} className="inline-flex items-center gap-1.5 text-xs">
      <UtilisationIcon utilisation={utilisation} size={10} />
      {UTILISATION_LABELS[utilisation]}
    </Pill>
  );
}

/** A parcel's suggested pathway with its colour, and its first risk flag below. */
export function PathwayCell({ parcel }: { parcel: RegisterParcel }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-2">
        <PathwaySwatch outcome={parcel.outcome} />
        {OUTCOME_LABELS[parcel.outcome]}
      </span>
      {parcel.flag && <span className="text-xs text-amber-ink">{parcel.flag}</span>}
    </span>
  );
}

/** Props shared by the table and the phone cards. */
export interface ParcelListProps {
  rows: readonly RegisterParcel[];
  totalParcels: number;
  filters: ParcelFilters;
  sort: ParcelSort;
  selectedId: string | null;
  /**
   * The parcel named in the URL, kept when the sort changes. Null when the
   * panel shows the first parcel only because none was chosen, so the new
   * first parcel is shown after sorting, as after filtering.
   */
  requestedId: string | null;
  /** Called when a parcel ID is activated, before the URL changes. */
  onSelect: (id: string) => void;
}

/** The link on a parcel ID that selects the parcel (the detail panel shows it). */
export function SelectLink({
  parcel,
  filters,
  sort,
  selected,
  onSelect,
}: {
  parcel: RegisterParcel;
  filters: ParcelFilters;
  sort: ParcelSort;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <Link
      href={registerHref(filters, parcel.id, sort)}
      scroll={false}
      replace
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(parcel.id)}
      className="font-semibold tabular-nums"
    >
      {parcel.id}
      <span className="sr-only"> — show details</span>
    </Link>
  );
}

const RIGHT: ReadonlySet<SortKey> = new Set(["area"]);

/**
 * The register's parcel table, from 640 px (tickets 15 and 30). Every column
 * header sorts the table through the URL (`?sort=area&dir=desc`) and carries
 * `aria-sort` when it is the sorted column. Each parcel ID selects the parcel.
 */
export function ParcelTable({ rows, totalParcels, filters, sort, selectedId, requestedId, onSelect }: ParcelListProps) {
  const shown = rows.length === totalParcels ? `${totalParcels}` : `${rows.length} of ${totalParcels}`;
  const estimated = rows.filter((p) => p.estimateOf !== null).length;
  return (
    <TableScroll label="Parcel table, scrolls sideways on small screens">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="px-4 py-3.5 text-left text-[13px] text-muted">
          {shown} parcels{estimated > 0 ? `, ${estimated} of them estimated` : ""} · sorted by {sortText(sort).replace(/^\S/, (c) => c.toLowerCase())} · area in
          hectares · suggested pathway is advisory
        </caption>
        <thead>
          <tr className="border-b border-line bg-canvas">
            {SORT_KEYS.map((key) => {
              const next = nextSort(sort, key);
              return (
                <SortableHeader
                  key={key}
                  label={SORT_LABELS[key]}
                  align={RIGHT.has(key) ? "right" : "left"}
                  direction={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  nextDirection={next.dir === "asc" ? "ascending" : "descending"}
                  href={registerHref(filters, requestedId, next)}
                  replace
                />
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const selected = p.id === selectedId;
            return (
              <tr
                key={p.id}
                className={`border-t border-line-soft ${selected ? "bg-teal-wash shadow-[inset_3px_0_0_var(--color-teal)]" : "hover:bg-canvas"}`}
              >
                <th scope="row" className="whitespace-nowrap px-4 py-2.5 text-left">
                  <SelectLink parcel={p} filters={filters} sort={sort} selected={selected} onSelect={onSelect} />
                  {p.estimateOf !== null && <EstimatePill className="mt-1 block w-fit text-xs font-semibold" />}
                </th>
                <td className="px-3 py-2.5">
                  <span className="flex flex-col">
                    <span>{p.district}</span>
                    <span className="text-xs text-muted">{p.state}</span>
                  </span>
                </td>
                <td className="px-3 py-2.5">{p.ministry}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatHectaresNumber(p.areaHa)}</td>
                <td className="px-3 py-2.5">
                  <UtilisationPill utilisation={p.utilisation} />
                </td>
                <td className="px-3 py-2.5">
                  <PathwayCell parcel={p} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}
