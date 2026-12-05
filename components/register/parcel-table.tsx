import Link from "next/link";
import { Pill, TableScroll, type Tone } from "@/components/ui";
import type { ParcelFilters } from "@/lib/filters";
import { formatHectaresNumber } from "@/lib/format";
import { OUTCOME_LABELS, UTILISATION_LABELS } from "@/lib/overview";
import { registerHref, type RegisterParcel } from "@/lib/register";
import type { Utilisation } from "@/lib/types";

/** Pill colours by observed utilisation. Each pill also carries its label. */
export const UTILISATION_TONE: Readonly<Record<Utilisation, Tone>> = {
  idle: "idle",
  underutilised: "underutilised",
  utilised: "utilised",
  unknown: "neutral",
};

interface Props {
  rows: readonly RegisterParcel[];
  totalParcels: number;
  filters: ParcelFilters;
  selectedId: string | null;
  /** Called when a parcel ID is activated, before the URL changes. */
  onSelect: (id: string) => void;
}

/** The register's parcel table (ticket 15). Each parcel ID selects the parcel; each row links onwards. */
export function ParcelTable({ rows, totalParcels, filters, selectedId, onSelect }: Props) {
  const shown = rows.length === totalParcels ? `${totalParcels}` : `${rows.length} of ${totalParcels}`;
  return (
    <TableScroll label="Parcel table, scrolls sideways on small screens">
      <table className="w-full min-w-[700px] border-collapse text-sm">
        <caption className="px-4 py-3.5 text-left text-[13px] text-muted">
          {shown} synthetic parcels · area in hectares · suggested pathway is advisory
        </caption>
        <thead>
          <tr className="bg-canvas text-left text-body">
            <th scope="col" className="px-4 py-2.5 font-semibold">Parcel</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">State · district</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Ministry</th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">Area (ha)</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Utilisation</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Suggested pathway</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Open</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const selected = p.id === selectedId;
            return (
              <tr key={p.id} className={`border-t border-line-soft ${selected ? "bg-teal-wash" : ""}`}>
                <th scope="row" className="whitespace-nowrap px-4 py-3 text-left font-semibold">
                  <Link
                    href={registerHref(filters, p.id)}
                    scroll={false}
                    replace
                    aria-current={selected ? "true" : undefined}
                    onClick={() => onSelect(p.id)}
                    className="text-navy"
                  >
                    {p.id}
                    <span className="sr-only"> — show details</span>
                  </Link>
                </th>
                <td className="px-3 py-3">
                  {p.state} · {p.district}
                </td>
                <td className="px-3 py-3">{p.ministry}</td>
                <td className="px-3 py-3 text-right tabular-nums">{formatHectaresNumber(p.areaHa)}</td>
                <td className="px-3 py-3">
                  <Pill tone={UTILISATION_TONE[p.utilisation]} className="font-semibold">
                    {UTILISATION_LABELS[p.utilisation]}
                  </Pill>
                </td>
                <td className="px-3 py-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold">{OUTCOME_LABELS[p.outcome]}</span>
                    {p.flag && <span className="text-xs text-amber-ink">{p.flag}</span>}
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-3">
                  <span className="flex flex-col gap-1">
                    <Link href={`/assessment/${p.id}`} className="font-semibold">
                      Assess<span className="sr-only"> {p.id}</span>
                    </Link>
                    <Link href={`/scenarios/${p.id}`} className="font-semibold">
                      Scenarios<span className="sr-only"> for {p.id}</span>
                    </Link>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}
