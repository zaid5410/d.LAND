import Link from "next/link";
import { Card, Pill, TableScroll } from "@/components/ui";
import {
  PTP_IDLE_FIGURE,
  ptpFigureRows,
  ptpFigureTotals,
  type PtpIdleFigure,
} from "@/lib/config/ptp-idle-figure";
import { formatDate, formatHectares, formatPercent } from "@/lib/format";

// The idle-land figure for Pesuruhjaya Tanah Persekutuan (PTP), by state, for
// learning only (ticket 34, D24; ARCHITECTURE.md §10.2).
// Server components: the figure is a constant, so nothing is sent to the
// browser but HTML. Always labelled "For learning only", and always says it is
// not added to the synthetic figures or to the Kuala Lumpur figure.

const lotsText = (n: number) => `${n} ${n === 1 ? "lot" : "lots"}`;
const statesText = (n: number) => `${n} ${n === 1 ? "state or federal territory" : "states and federal territories"}`;

function SourceLine({ figure }: { figure: PtpIdleFigure }) {
  const { system, title, asOf, latestRegistration } = figure.source;
  return (
    <>
      Source: {system}, <cite>{title}</cite>, for {figure.holder}, status as at {formatDate(asOf)}. The latest title
      registration among the counted lots is {formatDate(latestRegistration)}.
    </>
  );
}

/** How the lots were counted: "no federal development plan", and the rented lots left out. */
function CountingRule({ figure }: { figure: PtpIdleFigure }) {
  const { lots } = ptpFigureTotals(figure);
  const left = figure.source.lotsListed - lots;
  return (
    <>
      A lot counts as idle when the list notes no federal development plan for it (“TIADA URUSAN”).{" "}
      {left > 0
        ? `Of the ${figure.source.lotsListed} lots listed, the ${left} rented ${left === 1 ? "lot is" : "lots are"} left out.`
        : `All ${figure.source.lotsListed} lots listed are counted.`}
    </>
  );
}

/** The full figure, with its table by state, for /states. */
export function PtpIdleFigureCard({ figure = PTP_IDLE_FIGURE }: { figure?: PtpIdleFigure }) {
  const totals = ptpFigureTotals(figure);
  const rows = ptpFigureRows(figure);
  return (
    <Card id="ptp-idle" aria-labelledby="ptp-figure-h" data-testid="ptp-figure" className="flex min-w-0 scroll-mt-24 flex-col">
      <div className="flex flex-col gap-2 px-4 pt-4 pb-3">
        <div>
          <Pill tone="navy">For learning only</Pill>
        </div>
        <h2 id="ptp-figure-h" className="text-h3 font-bold text-navy">
          Idle federal land held by {figure.holder}
        </h2>
        <p data-testid="ptp-figure-totals" className="text-[15px] text-body">
          <strong className="tabular-nums text-navy">{lotsText(totals.lots)}</strong> ·{" "}
          <strong className="tabular-nums text-navy">{formatHectares(totals.ha, 2)}</strong>, in{" "}
          {statesText(rows.length)}.
        </p>
      </div>
      <TableScroll label="Idle land held by PTP by state, scrolls sideways on small screens">
        <table className="w-full min-w-[440px] border-collapse text-sm">
          <caption className="sr-only">
            Idle federal lots held by {figure.holder} by state, largest area first, for learning only
          </caption>
          <thead>
            <tr className="bg-canvas text-left">
              <th scope="col" className="sticky left-0 z-10 bg-canvas px-3 py-2.5 font-semibold">
                State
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
              <tr key={row.state} className="border-t border-line-soft">
                <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2.5 text-left font-semibold">
                  {row.state}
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
        <p data-testid="ptp-figure-source">
          <SourceLine figure={figure} />
        </p>
        <p data-testid="ptp-figure-rule">
          <CountingRule figure={figure} />
        </p>
        <p>
          For learning purposes only, not for official use. Totals by state only: no lot numbers, titles, file numbers
          or locations are held in d.LAND. Its lots are also listed in the land register as estimated lots, each an
          equal share of its state&apos;s area, and are counted in the totals above. This table does not change with the
          page&apos;s filters. Its lots in W.P. Kuala Lumpur are different lots from the Kuala Lumpur figure&apos;s, so
          both are listed.
        </p>
      </div>
    </Card>
  );
}

/** A one-line summary for the Overview, linking to the full figure. */
export function PtpIdleFigureSummary({ figure = PTP_IDLE_FIGURE }: { figure?: PtpIdleFigure }) {
  const totals = ptpFigureTotals(figure);
  const states = ptpFigureRows(figure).length;
  return (
    <Card aria-labelledby="ptp-figure-summary-h" data-testid="ptp-figure-summary" className="flex flex-col gap-2 p-4">
      <div>
        <Pill tone="navy">For learning only</Pill>
      </div>
      <h2 id="ptp-figure-summary-h" className="text-h3 font-bold text-navy">
        <span className="tabular-nums">{totals.lots}</span> idle federal {totals.lots === 1 ? "lot" : "lots"} ·{" "}
        <span className="tabular-nums">{formatHectares(totals.ha, 2)}</span> held by PTP in {statesText(states)}
      </h2>
      <p className="text-[13px] leading-5 text-body">
        <SourceLine figure={figure} /> For learning purposes only, not for official use. Its lots are listed in the
        land register as estimated lots, apart from the Kuala Lumpur figure&apos;s.{" "}
        <Link href="/states#ptp-idle" className="font-semibold">
          See the PTP figure by state
        </Link>
      </p>
    </Card>
  );
}
