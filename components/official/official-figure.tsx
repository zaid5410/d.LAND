import Link from "next/link";
import { Card, Pill, TableScroll } from "@/components/ui";
import {
  OFFICIAL_KL_IDLE,
  officialFigureRows,
  officialFigureTotals,
  type OfficialFigure,
} from "@/lib/config/official-figures";
import { formatDate, formatHectares, formatPercent } from "@/lib/format";

// The official aggregate figure (ticket 33, D24; ARCHITECTURE.md §10.2).
// Server components: the figure is a constant, so nothing is sent to the
// browser but HTML. Always labelled "Official figure", and always says it is
// not added to the synthetic figures.

const lotsText = (n: number) => `${n} ${n === 1 ? "lot" : "lots"}`;

/** "The list is undated; its latest title registration is 21 Jan 2025." */
function datedText(figure: OfficialFigure): string {
  const latest = formatDate(figure.source.latestRegistration);
  return figure.source.asOf === null
    ? `The list is undated; its latest title registration is ${latest}.`
    : `List dated ${formatDate(figure.source.asOf)}; its latest title registration is ${latest}.`;
}

function SourceLine({ figure }: { figure: OfficialFigure }) {
  const { publisher, unit, title } = figure.source;
  return (
    <>
      Source: {publisher}, {unit}, <cite>{title}</cite>. {datedText(figure)}
    </>
  );
}

/** The full figure, with its table by ministry, for /states. */
export function OfficialFigureCard({ figure = OFFICIAL_KL_IDLE }: { figure?: OfficialFigure }) {
  const totals = officialFigureTotals(figure);
  const rows = officialFigureRows(figure);
  return (
    <Card id="official-kl" aria-labelledby="official-h" data-testid="official-figure" className="flex min-w-0 scroll-mt-24 flex-col">
      <div className="flex flex-col gap-2 px-4 pt-4 pb-3">
        <div>
          <Pill tone="navy">Official figure</Pill>
        </div>
        <h2 id="official-h" className="text-h3 font-bold text-navy">
          Idle federal land in {figure.state}
        </h2>
        <p data-testid="official-totals" className="text-[15px] text-body">
          <strong className="tabular-nums text-navy">{lotsText(totals.lots)}</strong> ·{" "}
          <strong className="tabular-nums text-navy">{formatHectares(totals.ha, 2)}</strong>, held by{" "}
          {rows.length} {rows.length === 1 ? "ministry or department" : "ministries and departments"}.
        </p>
      </div>
      <TableScroll label="Official idle land in W.P. Kuala Lumpur, scrolls sideways on small screens">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <caption className="sr-only">
            Official figure: idle federal lots in {figure.state} by ministry, largest area first
          </caption>
          <thead>
            <tr className="bg-canvas text-left">
              <th scope="col" className="sticky left-0 z-10 bg-canvas px-3 py-2.5 font-semibold">
                Ministry or department
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                Idle lots
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                Area
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                Share of area
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.ministry} className="border-t border-line-soft">
                <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2.5 text-left font-normal">
                  <span className="font-semibold">{row.nameEn}</span> ({row.ministry})
                </th>
                <td className="px-3 py-2.5 text-right tabular-nums">{row.lots}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatHectares(row.ha, 2)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatPercent(row.sharePct, 1)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line bg-canvas font-semibold">
              <th scope="row" className="sticky left-0 z-10 bg-canvas px-3 py-2.5 text-left">
                Total
              </th>
              <td className="px-3 py-2.5 text-right tabular-nums">{totals.lots}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{formatHectares(totals.ha, 2)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{formatPercent(100, 1)}</td>
            </tr>
          </tfoot>
        </table>
      </TableScroll>
      <div className="flex flex-col gap-1.5 px-4 pt-3 pb-4 text-[13px] leading-5 text-body">
        <p data-testid="official-source">
          <SourceLine figure={figure} />
        </p>
        <p>
          Totals only: no lot numbers, titles or locations are held in d.LAND. This figure is not added to the synthetic
          figures above and does not change with their filters.
        </p>
      </div>
    </Card>
  );
}

/** A one-line summary for the Overview, linking to the full figure. */
export function OfficialFigureSummary({ figure = OFFICIAL_KL_IDLE }: { figure?: OfficialFigure }) {
  const totals = officialFigureTotals(figure);
  return (
    <Card aria-labelledby="official-summary-h" data-testid="official-summary" className="flex flex-col gap-2 p-4">
      <div>
        <Pill tone="navy">Official figure</Pill>
      </div>
      <h2 id="official-summary-h" className="text-h3 font-bold text-navy">
        <span className="tabular-nums">{totals.lots}</span> idle federal {totals.lots === 1 ? "lot" : "lots"} ·{" "}
        <span className="tabular-nums">{formatHectares(totals.ha, 2)}</span> in {figure.state}
      </h2>
      <p className="text-[13px] leading-5 text-body">
        <SourceLine figure={figure} /> Not added to the synthetic figures above.{" "}
        <Link href="/states#official-kl" className="font-semibold">
          See the figure by ministry
        </Link>
      </p>
    </Card>
  );
}
