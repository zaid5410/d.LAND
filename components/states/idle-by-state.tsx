"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { FilterBar } from "@/components/register/filter-bar";
import { Card, TableScroll } from "@/components/ui";
import { applyFilters, EMPTY_FILTERS, parseFilters, type FilterableParcel, type ParcelFilters } from "@/lib/filters";
import { formatHectares, formatHectaresNumber } from "@/lib/format";
import {
  registerLinkFor,
  summariseIdleByState,
  unknownNote,
  type IdleParcel,
  type IdleUtilisation,
  type LandFigure,
  type StateIdleRow,
} from "@/lib/states";

/** What the page needs about one parcel: enough to filter it and count it. */
export type StateSummaryParcel = FilterableParcel & IdleParcel;

interface Props {
  parcels: readonly StateSummaryParcel[];
  ministries: readonly string[];
}

const plural = (n: number) => `${n} ${n === 1 ? "parcel" : "parcels"}`;

const TILES: { key: "idle" | "underutilised" | "combined"; label: string }[] = [
  { key: "idle", label: "Idle land" },
  { key: "underutilised", label: "Underutilised land" },
  { key: "combined", label: "Idle and underutilised" },
];

const UTILISATION_WORD: Readonly<Record<IdleUtilisation, string>> = { idle: "idle", underutilised: "underutilised" };

/** A parcel count that links to the register filtered to that state and utilisation. None for zero. */
function CountLink({
  row,
  utilisation,
  ministry,
}: {
  row: StateIdleRow;
  utilisation: IdleUtilisation;
  ministry: string | null;
}) {
  const count = row[utilisation].parcels;
  if (count === 0) return <>0</>;
  return (
    <Link href={registerLinkFor(row.state, utilisation, ministry)} className="font-semibold">
      {count}
      <span className="sr-only">
        {" "}
        {UTILISATION_WORD[utilisation]} {count === 1 ? "parcel" : "parcels"} in {row.state}, open in the land register
      </span>
    </Link>
  );
}

function HaCell({ figure }: { figure: LandFigure }) {
  return <td className="px-3 py-3 text-right tabular-nums">{formatHectaresNumber(figure.ha)}</td>;
}

/**
 * The state summary's filtered content (ticket 25). Reads the ministry filter
 * from the URL, so it must sit inside a `<Suspense>` boundary. The tiles, the
 * chart and the table all come from the same summary.
 */
export function IdleByState({ parcels, ministries }: Props) {
  const searchParams = useSearchParams();
  // Only the ministry filter applies here; other filter parameters are ignored.
  const filters: ParcelFilters = useMemo(
    () => ({ ...EMPTY_FILTERS, ministry: parseFilters(searchParams).ministry }),
    [searchParams],
  );
  const shown = useMemo(() => applyFilters(parcels, filters), [parcels, filters]);
  const { rows, total } = useMemo(() => summariseIdleByState(shown), [shown]);
  const maxHa = Math.max(0, ...rows.map((r) => r.combined.ha));
  const scope = filters.ministry === null ? "All ministries" : `Ministry: ${filters.ministry}`;

  return (
    <>
      <FilterBar
        idPrefix="s"
        filters={filters}
        states={[]}
        ministries={ministries}
        fields={["ministry"]}
        countText={`Summarising ${shown.length} of ${parcels.length} parcels`}
      />

      {shown.length === 0 && filters.ministry !== null && (
        <p className="rounded-[10px] border border-line bg-white px-5 py-4 text-[15px] text-body">
          No parcels match these filters —{" "}
          <Link href="/states" scroll={false} className="font-semibold">
            clear filters
          </Link>
          .
        </p>
      )}

      <section aria-labelledby="totals-h" className="flex flex-col gap-3">
        <h2 id="totals-h" className="sr-only">
          Malaysia totals
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
          {TILES.map((t) => (
            <div
              key={t.key}
              data-testid={`tile-${t.key}`}
              className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-white p-[18px]"
            >
              <span className="text-[13px] font-semibold text-muted">{t.label}</span>
              <span className="text-2xl font-bold tracking-tight text-navy sm:whitespace-nowrap">
                {formatHectares(total[t.key].ha)}
              </span>
              <span className="text-[15px] font-semibold text-body">{plural(total[t.key].parcels)}</span>
              <span className="text-xs text-subtle">Malaysia · {scope}</span>
            </div>
          ))}
        </div>
        <p data-testid="unknown-note" className="text-sm text-body">
          {unknownNote(total.unknownParcels)}
        </p>
      </section>

      <Card aria-labelledby="chart-h" className="flex min-w-0 flex-col gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 id="chart-h" className="text-lg font-bold text-navy">
            Idle and underutilised area by state
          </h2>
          <p id="chart-desc" className="text-[13px] text-subtle">
            Combined hectares for each state and federal territory. Each bar is labelled with its value; the table below
            holds the same figures.
          </p>
        </div>
        <ul aria-label="Combined idle and underutilised hectares by state" aria-describedby="chart-desc" className="flex flex-col gap-2.5">
          {rows.map((row) => (
            <li
              key={row.state}
              data-testid="chart-row"
              className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-[170px_1fr_150px] sm:items-center sm:gap-3"
            >
              <span className="font-semibold">{row.state}</span>
              <div aria-hidden="true" className="h-3 overflow-hidden rounded-md bg-line-soft">
                <div
                  className="h-3 rounded-md bg-idle"
                  style={{ width: `${maxHa === 0 ? 0 : (row.combined.ha / maxHa) * 100}%` }}
                />
              </div>
              <span data-testid="chart-value" className="tabular-nums sm:text-right">
                {formatHectares(row.combined.ha)} · {plural(row.combined.parcels)}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card aria-labelledby="table-h" className="flex min-w-0 flex-col">
        <h2 id="table-h" className="px-5 pt-5 text-lg font-bold text-navy">
          Figures by state
        </h2>
        <TableScroll label="Idle and underutilised land by state, scrolls sideways on small screens">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <caption className="px-5 py-3.5 text-left text-[13px] text-subtle">
              Idle and underutilised synthetic parcels by state · {scope} · area in hectares · parcels with unknown
              utilisation are counted separately
            </caption>
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="px-5 py-2.5 font-semibold">State</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Idle parcels</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Idle (ha)</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Underutilised parcels</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Underutilised (ha)</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Combined parcels</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Combined (ha)</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Unknown utilisation</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.state} className="border-t border-line-soft">
                  <th scope="row" className="whitespace-nowrap px-5 py-3 text-left font-semibold">
                    {row.state}
                  </th>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <CountLink row={row} utilisation="idle" ministry={filters.ministry} />
                  </td>
                  <HaCell figure={row.idle} />
                  <td className="px-3 py-3 text-right tabular-nums">
                    <CountLink row={row} utilisation="underutilised" ministry={filters.ministry} />
                  </td>
                  <HaCell figure={row.underutilised} />
                  <td className="px-3 py-3 text-right tabular-nums">{row.combined.parcels}</td>
                  <HaCell figure={row.combined} />
                  <td className="px-3 py-3 text-right tabular-nums">{row.unknownParcels}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-line bg-canvas font-semibold">
                <th scope="row" className="px-5 py-3 text-left">
                  Malaysia
                </th>
                <td className="px-3 py-3 text-right tabular-nums">{total.idle.parcels}</td>
                <HaCell figure={total.idle} />
                <td className="px-3 py-3 text-right tabular-nums">{total.underutilised.parcels}</td>
                <HaCell figure={total.underutilised} />
                <td className="px-3 py-3 text-right tabular-nums">{total.combined.parcels}</td>
                <HaCell figure={total.combined} />
                <td className="px-3 py-3 text-right tabular-nums">{total.unknownParcels}</td>
              </tr>
            </tfoot>
          </table>
        </TableScroll>
      </Card>
    </>
  );
}
