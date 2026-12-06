import { Card } from "@/components/ui";
import { formatHectaresNumber, formatHectares, formatPercent } from "@/lib/format";
import { UTILISATION_LABELS, utilisationByArea, type OverviewRow } from "@/lib/overview";
import type { Utilisation } from "@/lib/types";

const FILL: Readonly<Record<Utilisation, string>> = {
  idle: "bg-idle",
  underutilised: "bg-under",
  utilised: "bg-utilised",
  unknown: "bg-unknown",
};

/**
 * "Utilisation by area" (ticket 29): one bar split by observed utilisation,
 * and a table with the same figures, so colour is never the only cue.
 */
export function UtilisationByArea({ rows }: { rows: readonly Pick<OverviewRow, "utilisation" | "areaHa">[] }) {
  const summary = utilisationByArea(rows);
  return (
    <Card aria-labelledby="util-h" className="flex min-w-0 flex-col gap-3.5 p-4 sm:p-6">
      <div className="flex flex-col gap-0.5">
        <h2 id="util-h" className="text-lg font-bold text-navy">
          Utilisation by area
        </h2>
        <span className="text-[13px] text-muted">{formatHectares(summary.totalHa)} in total</span>
      </div>
      {summary.totalHa > 0 && (
        <div aria-hidden="true" className="flex h-7 gap-0.5 overflow-hidden rounded-control">
          {summary.rows
            .filter((r) => r.ha > 0)
            .map((r) => (
              <span key={r.utilisation} className={FILL[r.utilisation]} style={{ width: `${r.share}%` }} />
            ))}
        </div>
      )}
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
          {summary.rows.map((r) => (
            <tr key={r.utilisation} data-testid={`util-${r.utilisation}`} className="border-t border-line-soft">
              <th scope="row" className="py-2 text-left font-medium">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className={`size-3 rounded-[3px] ${FILL[r.utilisation]}`} />
                  {UTILISATION_LABELS[r.utilisation]}
                </span>
              </th>
              <td className="text-right tabular-nums">{r.parcels}</td>
              <td className="text-right tabular-nums">{formatHectaresNumber(r.ha)}</td>
              <td className="text-right text-body tabular-nums">{formatPercent(r.share)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
