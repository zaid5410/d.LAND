import Link from "next/link";
import { Card, Pill, TableScroll } from "@/components/ui";
import {
  KL_IDLE_FIGURE,
  figureRows,
  figureTotals,
  type IdleLandFigure,
} from "@/lib/config/kl-idle-figure";
import { formatDate, formatHectares, formatPercent } from "@/lib/format";

// The Kuala Lumpur idle-land figure, for learning only (ticket 33, D24;
// ARCHITECTURE.md §10.2).
// Server components: the figure is a constant, so nothing is sent to the
// browser but HTML. Always labelled "For learning only", and always says it is
// not added to the synthetic figures.

const lotsText = (n: number) => `${n} ${n === 1 ? "lot" : "lots"}`;

/** "The list is undated; its latest title registration is 21 Jan 2025." */
function datedText(figure: IdleLandFigure): string {
  const latest = formatDate(figure.source.latestRegistration);
  return figure.source.asOf === null
    ? `The list is undated; its latest title registration is ${latest}.`
    : `List dated ${formatDate(figure.source.asOf)}; its latest title registration is ${latest}.`;
}

function SourceLine({ figure }: { figure: IdleLandFigure }) {
  const { publisher, unit, title } = figure.source;
  return (
    <>
      Source: {publisher}, {unit}, <cite>{title}</cite>. {datedText(figure)}
    </>
  );
}

/** The full figure, with its table by ministry, for /states. */
export function KlIdleFigureCard({ figure = KL_IDLE_FIGURE }: { figure?: IdleLandFigure }) {
  const totals = figureTotals(figure);
  const rows = figureRows(figure);
  return (
    <Card id="kl-idle" aria-labelledby="kl-figure-h" data-testid="kl-figure" className="flex min-w-0 scroll-mt-24 flex-col">
      <div className="flex flex-col gap-2 px-4 pt-4 pb-3">
        <div>
          <Pill tone="navy">For learning only</Pill>
        </div>
        <h2 id="kl-figure-h" className="text-h3 font-bold text-navy">
          Idle federal land in {figure.state}
        </h2>
        <p data-testid="kl-figure-totals" className="text-[15px] text-body">
          <strong className="tabular-nums text-navy">{lotsText(totals.lots)}</strong> ·{" "}
          <strong className="tabular-nums text-navy">{formatHectares(totals.ha, 2)}</strong>, held by{" "}
          {rows.length} {rows.length === 1 ? "ministry or department" : "ministries and departments"}.
        </p>
      </div>
      <TableScroll label="Idle land in W.P. Kuala Lumpur, scrolls sideways on small screens">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <caption className="sr-only">
            Idle federal lots in {figure.state} by ministry, largest area first, for learning only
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
        <p data-testid="kl-figure-source">
          <SourceLine figure={figure} />
        </p>
        <p>
          For learning purposes only, not for official use. Totals only: no lot numbers, titles or locations are held in
          d.LAND. Its lots are also listed in the land register as estimated lots, each an equal share of its
          ministry&apos;s area, and are counted in the totals above. This table does not change with the page&apos;s
          filters.
        </p>
      </div>
    </Card>
  );
}

/** A one-line summary for the Overview, linking to the full figure. */
export function KlIdleFigureSummary({ figure = KL_IDLE_FIGURE }: { figure?: IdleLandFigure }) {
  const totals = figureTotals(figure);
  return (
    <Card aria-labelledby="kl-figure-summary-h" data-testid="kl-figure-summary" className="flex flex-col gap-2 p-4">
      <div>
        <Pill tone="navy">For learning only</Pill>
      </div>
      <h2 id="kl-figure-summary-h" className="text-h3 font-bold text-navy">
        <span className="tabular-nums">{totals.lots}</span> idle federal {totals.lots === 1 ? "lot" : "lots"} ·{" "}
        <span className="tabular-nums">{formatHectares(totals.ha, 2)}</span> in {figure.state}
      </h2>
      <p className="text-[13px] leading-5 text-body">
        <SourceLine figure={figure} /> For learning purposes only, not for official use. Its lots are listed in the
        land register as estimated lots.{" "}
        <Link href="/states#kl-idle" className="font-semibold">
          See the figure by ministry
        </Link>
      </p>
    </Card>
  );
}
