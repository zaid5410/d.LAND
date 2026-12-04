"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { FilterBar } from "@/components/register/filter-bar";
import { Card, TableScroll } from "@/components/ui";
import { applyFilters, EMPTY_FILTERS, parseFilters, type FilterableParcel, type ParcelFilters } from "@/lib/filters";
import { formatHectares, formatHectaresNumber, formatPercent } from "@/lib/format";
import {
  ministryRegisterLink,
  SUMMARY_UTILISATIONS,
  summariseByMinistry,
  type MinistryFigures,
  type MinistryParcel,
} from "@/lib/ministries";
import { UTILISATION_LABELS } from "@/lib/overview";

/** What the page needs about one parcel: enough to filter it and count it. */
export type MinistrySummaryParcel = FilterableParcel & MinistryParcel;

interface Props {
  parcels: readonly MinistrySummaryParcel[];
  states: readonly string[];
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** A share to one decimal place, or a dash when there is nothing to share. */
const shareText = (value: number | null) => (value === null ? "—" : formatPercent(value, 1));

const num = "px-3 py-3 text-right tabular-nums";

/** The figures after the ministry name: totals, shares, then each utilisation. */
function FigureCells({ figures }: { figures: MinistryFigures }) {
  return (
    <>
      <td className={num}>{figures.parcels}</td>
      <td className={num}>{formatHectaresNumber(figures.ha)}</td>
      <td className={num}>{shareText(figures.parcelShare)}</td>
      <td className={num}>{shareText(figures.areaShare)}</td>
      {SUMMARY_UTILISATIONS.map((u) => (
        <FigurePair key={u} parcels={figures.byUtilisation[u].parcels} ha={figures.byUtilisation[u].ha} />
      ))}
    </>
  );
}

function FigurePair({ parcels, ha }: { parcels: number; ha: number }) {
  return (
    <>
      <td className={`${num} border-l border-line-soft`}>{parcels}</td>
      <td className={num}>{formatHectaresNumber(ha)}</td>
    </>
  );
}

/**
 * The ministry summary's filtered content (ticket 24). Reads the state filter
 * from the URL, so it must sit inside a `<Suspense>` boundary. The tiles and
 * the table come from the same summary.
 */
export function LandByMinistry({ parcels, states }: Props) {
  const searchParams = useSearchParams();
  // Only the state filter applies here; other filter parameters are ignored.
  const filters: ParcelFilters = useMemo(
    () => ({ ...EMPTY_FILTERS, state: parseFilters(searchParams).state }),
    [searchParams],
  );
  const shown = useMemo(() => applyFilters(parcels, filters), [parcels, filters]);
  const { rows, total } = useMemo(() => summariseByMinistry(shown), [shown]);
  const scope = filters.state === null ? "All states" : `State: ${filters.state}`;

  const tiles = [
    { key: "ministries", label: "Ministries", value: String(rows.length), note: "holding at least one parcel" },
    { key: "parcels", label: "Parcels", value: total.parcels.toLocaleString("en-GB"), note: "synthetic federal parcels" },
    { key: "hectares", label: "Total area", value: formatHectares(total.ha), note: plural(total.parcels, "parcel", "parcels") },
  ];

  return (
    <>
      <FilterBar
        idPrefix="m"
        filters={filters}
        states={states}
        ministries={[]}
        fields={["state"]}
        countText={`Summarising ${shown.length} of ${parcels.length} parcels`}
      />

      {shown.length === 0 && (
        <p data-testid="empty-state" className="rounded-[10px] border border-line bg-white px-5 py-4 text-[15px] text-body">
          No parcels match these filters —{" "}
          <Link href="/admin/ministries" scroll={false} className="font-semibold">
            clear filters
          </Link>
          .
        </p>
      )}

      <section aria-labelledby="totals-h" className="flex flex-col gap-3">
        <h2 id="totals-h" className="sr-only">
          Totals
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
          {tiles.map((t) => (
            <div
              key={t.key}
              data-testid={`tile-${t.key}`}
              className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-white p-[18px]"
            >
              <span className="text-[13px] font-semibold text-muted">{t.label}</span>
              <span className="text-2xl font-bold tracking-tight text-navy sm:whitespace-nowrap">{t.value}</span>
              <span className="text-[15px] text-body">{t.note}</span>
              <span className="text-xs text-subtle">{scope}</span>
            </div>
          ))}
        </div>
      </section>

      {rows.length > 0 && (
        <Card aria-labelledby="table-h" className="flex min-w-0 flex-col">
          <h2 id="table-h" className="px-5 pt-5 text-lg font-bold text-navy">
            Figures by ministry
          </h2>
          <TableScroll label="Land by ministry, scrolls sideways on small screens">
            <table className="w-full min-w-[1100px] border-collapse text-sm">
              <caption className="px-5 py-3.5 text-left text-[13px] text-subtle">
                Synthetic federal parcels by ministry, largest total area first · {scope} · area in hectares · shares
                are of all the parcels and hectares shown, rounded, so they may not add up to exactly 100%
              </caption>
              <thead>
                <tr className="bg-canvas text-left text-body">
                  <th scope="col" rowSpan={2} className="px-5 py-2.5 align-bottom font-semibold">
                    Ministry
                  </th>
                  <th scope="colgroup" colSpan={2} className="px-3 pt-2.5 text-center font-semibold">
                    Total
                  </th>
                  <th scope="colgroup" colSpan={2} className="px-3 pt-2.5 text-center font-semibold">
                    Share of all
                  </th>
                  {SUMMARY_UTILISATIONS.map((u) => (
                    <th key={u} scope="colgroup" colSpan={2} className="border-l border-line-soft px-3 pt-2.5 text-center font-semibold">
                      {UTILISATION_LABELS[u]}
                    </th>
                  ))}
                </tr>
                <tr className="bg-canvas text-body">
                  <th scope="col" className="px-3 pb-2.5 text-right font-semibold">Parcels</th>
                  <th scope="col" className="px-3 pb-2.5 text-right font-semibold">ha</th>
                  <th scope="col" className="px-3 pb-2.5 text-right font-semibold">Parcels</th>
                  <th scope="col" className="px-3 pb-2.5 text-right font-semibold">Area</th>
                  {SUMMARY_UTILISATIONS.map((u) => (
                    <FigureHeaders key={u} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.code} className="border-t border-line-soft">
                    <th scope="row" className="min-w-[220px] px-5 py-3 text-left font-normal">
                      <Link href={ministryRegisterLink(row.code, filters.state)} className="font-semibold">
                        {row.nameEn} ({row.code})
                        <span className="sr-only">, open in the land register</span>
                      </Link>
                      <span lang="ms" className="block text-[13px] text-subtle">
                        {row.nameMs}
                      </span>
                    </th>
                    <FigureCells figures={row} />
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-line bg-canvas font-semibold">
                  <th scope="row" className="px-5 py-3 text-left">
                    All ministries
                  </th>
                  <FigureCells figures={total} />
                </tr>
              </tfoot>
            </table>
          </TableScroll>
        </Card>
      )}
    </>
  );
}

function FigureHeaders() {
  return (
    <>
      <th scope="col" className="border-l border-line-soft px-3 pb-2.5 text-right font-semibold">
        Parcels
      </th>
      <th scope="col" className="px-3 pb-2.5 text-right font-semibold">
        ha
      </th>
    </>
  );
}
