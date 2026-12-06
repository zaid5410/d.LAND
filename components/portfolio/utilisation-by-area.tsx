import { Card } from "@/components/ui";
import { formatHectares, formatHectaresNumber } from "@/lib/format";
import { utilisationRows } from "@/lib/overview";
import type { PortfolioSummary } from "@/lib/portfolio";
import type { Utilisation } from "@/lib/types";

const SWATCH: Readonly<Record<Utilisation, string>> = {
  idle: "bg-idle",
  underutilised: "bg-under",
  utilised: "bg-utilised",
  unknown: "bg-unknown",
};

/**
 * Utilisation by area (ticket 29): one stacked bar of the area by observed
 * utilisation, and the same figures as a table, which is the bar's text
 * alternative.
 */
export function UtilisationByArea({ summary }: { summary: PortfolioSummary }) {
  const rows = utilisationRows(summary);
  return (
    <Card aria-labelledby="util-h" className="flex min-w-0 flex-col gap-3.5 p-4 sm:p-6">
      <div className="flex flex-col gap-0.5">
        <h2 id="util-h" className="text-lg font-bold text-navy">
          Utilisation by area
        </h2>
        <p className="text-[13px] text-muted">{formatHectares(summary.totalAreaHa)} in total</p>
      </div>
      <div aria-hidden="true" className="flex h-7 gap-0.5 overflow-hidden rounded-control bg-line-soft">
        {rows
          .filter((r) => r.pct > 0)
          .map((r) => (
            <span key={r.utilisation} className={SWATCH[r.utilisation]} style={{ width: `${r.pct}%` }} />
          ))}
      </div>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Utilisation by area and parcels</caption>
        <thead>
          <tr className="text-left text-[13px] text-muted">
            <th scope="col" className="py-1.5 font-semibold">
              Utilisation
            </th>
            <th scope="col" className="py-1.5 text-right font-semibold">
              Parcels
            </th>
            <th scope="col" className="py-1.5 text-right font-semibold">
              Hectares
            </th>
            <th scope="col" className="py-1.5 text-right font-semibold">
              Share
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.utilisation} className="border-t border-line-soft">
              <th scope="row" className="py-2 text-left font-medium">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className={`size-3 rounded-[3px] ${SWATCH[r.utilisation]}`} />
                  {r.label}
                </span>
              </th>
              <td className="text-right tabular-nums">{r.parcels}</td>
              <td className="text-right tabular-nums">{formatHectaresNumber(r.ha)}</td>
              <td className="text-right text-body tabular-nums">{r.share}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
