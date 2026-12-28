"use client";

import { EvidenceLinks } from "@/components/assessment/evidence-links";
import { TableScroll } from "@/components/ui";
import {
  EMISSION_GROUPS,
  EMISSION_LABELS,
  EMISSION_TIMING,
  formatDifference,
  formatTonnes,
  NOT_COMPARED_TEXT,
  type EmissionRow,
} from "@/lib/carbon";
import { EMISSION_SOURCES } from "@/lib/types";
import { useColumnChoice } from "./column-choice";
import { CELL_CLS, OptionHeading } from "./option-heading";

/** One option's estimate for one source and, for an option other than the baseline, the difference in words. */
function EmissionCell({ row, isBaseline }: { row: EmissionRow; isBaseline: boolean }) {
  // With no retain option there is nothing to compare: the page says so once, above.
  const comparison =
    isBaseline || row.notCompared === "no_baseline"
      ? null
      : row.difference === null
        ? NOT_COMPARED_TEXT[row.notCompared]
        : formatDifference(row.difference, row.source);
  return (
    <div className="flex flex-col gap-0.5">
      <span className={row.option === null ? "text-muted" : "font-semibold text-ink"}>{formatTonnes(row.option, row.source)}</span>
      {comparison !== null && <span className="text-[13px] text-body">{comparison}</span>}
    </div>
  );
}

/**
 * Likely emissions of each option beside retain's (ticket 46, D32): the
 * sources as rows and the options as columns, following the page's column
 * choice. There is no summary row: one-off and yearly figures sit under
 * separate headings and nothing is added up.
 */
export function EmissionsTable({ parcelId }: { parcelId: string }) {
  const { visible, baselineId } = useColumnChoice();
  return (
    <>
      <TableScroll label="Likely emissions table, scrolls sideways on small screens">
        <table
          className="w-full table-fixed border-collapse text-sm"
          style={{ minWidth: `${180 + 190 * visible.length}px` }}
          aria-describedby="emissions-note"
          data-testid="emissions-table"
        >
          <caption className="sr-only">Likely emissions of each option, by source, beside retain</caption>
          <colgroup>
            <col style={{ width: "180px" }} />
          </colgroup>
          <thead>
            <tr className="text-left align-bottom">
              <th scope="col" className="bg-canvas px-5 py-3 font-semibold text-body">
                Source
              </th>
              {visible.map((c) => (
                <OptionHeading key={c.id} column={c} />
              ))}
            </tr>
          </thead>
          {EMISSION_GROUPS.map(({ timing, heading }) => (
            <tbody key={timing}>
              <tr className="border-t border-line-soft bg-canvas">
                <th scope="rowgroup" colSpan={visible.length + 1} className="px-5 py-2 text-left text-[13px] font-bold text-navy">
                  {heading}
                </th>
              </tr>
              {EMISSION_SOURCES.filter((source) => EMISSION_TIMING[source] === timing).map((source) => (
                <tr key={source} className="border-t border-line-soft align-top" data-testid={`emissions-${source}`}>
                  <th scope="row" className="px-5 py-3 text-left font-semibold text-body">
                    {EMISSION_LABELS[source]}
                  </th>
                  {visible.map((c) => (
                    <td key={c.id} className={`px-3.5 py-3 ${CELL_CLS[c.tone]}`}>
                      <EmissionCell row={c.emissions.find((r) => r.source === source)!} isBaseline={c.id === baselineId} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </TableScroll>
      <div className="flex flex-col gap-4 border-t border-line-soft px-5 py-4" data-testid="emissions-reasons">
        <h3 className="text-[15px] font-bold text-navy">Reasons and evidence</h3>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-4 text-sm">
          {visible.map((c) => {
            const recorded = c.emissionSources.filter((s) => s.reason !== "");
            return (
              <section key={c.id} aria-label={`Reasons and evidence for ${c.name}`} className="flex min-w-0 flex-col gap-2">
                <h4 className="font-semibold text-ink">{c.name}</h4>
                {recorded.length === 0 ? (
                  <p className="text-muted">Nothing recorded: no source has been assessed.</p>
                ) : (
                  <dl className="flex flex-col gap-2">
                    {recorded.map((s) => (
                      <div key={s.source} className="break-words">
                        <dt className="font-semibold text-body">{EMISSION_LABELS[s.source]}</dt>
                        <dd className="text-body">{s.reason}</dd>
                        <dd className="text-body">
                          Evidence: <EvidenceLinks parcelId={parcelId} evidence={s.evidence} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
