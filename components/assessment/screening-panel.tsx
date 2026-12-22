import { ButtonLink, Card, Pill, TableScroll, type Tone } from "@/components/ui";
import { evidenceRefs } from "@/lib/assessment";
import { SCREENING_NOTE, screeningCoverage, screeningOf } from "@/lib/screening";
import type { Parcel, ScreeningLevel } from "@/lib/types";
import { EvidenceLinks } from "./evidence-links";

// The Carbon and climate screening panel on the assessment page (ticket 45;
// ARCHITECTURE.md §10.11, D31). A server component. It lists all seven
// conditions, each with its level in words; one with nothing recorded says
// "Not assessed". The findings are never added up or ranked.

/** Pill tones. High concern is not a failure, so the pass and fail tones are not used for the levels. */
const LEVEL_TONE: Readonly<Record<ScreeningLevel, Tone>> = { low: "info", moderate: "idle", high: "navy" };
/** Its own neutral style, never the one for low concern. */
const NOT_ASSESSED_TONE: Tone = "neutral";

export interface ScreeningPanelProps {
  parcel: Pick<Parcel, "id" | "evidence" | "screening">;
  isAdmin: boolean;
}

export function ScreeningPanel({ parcel, isAdmin }: ScreeningPanelProps) {
  return (
    <section id="screening" aria-labelledby="screening-heading" className="flex scroll-mt-24 flex-col gap-4" data-testid="screening">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1.5">
          <h2 id="screening-heading" className="text-h3 font-semibold text-navy">
            Carbon and climate screening
          </h2>
          <p className="text-[15px] text-body">{SCREENING_NOTE}</p>
          <p className="text-[15px] font-semibold text-ink" data-testid="screening-coverage">
            {screeningCoverage(parcel).text}
          </p>
        </div>
        {isAdmin && (
          <ButtonLink href={`/admin/parcels/${encodeURIComponent(parcel.id)}/edit?tab=screening`} variant="secondary">
            Edit screening
          </ButtonLink>
        )}
      </div>
      <Card className="overflow-hidden">
        <TableScroll label={`Carbon and climate screening of ${parcel.id}, scrolls sideways on small screens`}>
          <table className="w-full min-w-[640px] border-collapse text-sm" data-testid="screening-table">
            <caption className="sr-only">Seven land and climate conditions of {parcel.id}, each with its level of concern, reason and evidence</caption>
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="w-[22%] px-5 py-2.5 font-semibold">Condition</th>
                <th scope="col" className="w-[20%] px-3 py-2.5 font-semibold">Level of concern</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Reason</th>
                <th scope="col" className="w-[18%] px-5 py-2.5 font-semibold">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {screeningOf(parcel).map((row) => (
                <tr key={row.factor} className="border-t border-line-soft align-top" data-testid={`screening-${row.factor}`}>
                  <th scope="row" className="px-5 py-3 text-left font-semibold text-ink">{row.label}</th>
                  <td className="px-3 py-3">
                    <Pill tone={row.level === null ? NOT_ASSESSED_TONE : LEVEL_TONE[row.level]}>{row.levelLabel}</Pill>
                  </td>
                  <td className="break-words px-3 py-3 text-body">
                    {row.reason === "" ? <span className="text-muted">Nothing recorded</span> : row.reason}
                  </td>
                  <td className="px-5 py-3 text-body">
                    <EvidenceLinks parcelId={parcel.id} evidence={evidenceRefs(row.evidenceIds, parcel.evidence)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Card>
      <p className="text-[13px] text-muted">
        High concern can mean something worth protecting, such as dense tree cover, or a hazard, such as frequent flooding. Not assessed
        means nobody has looked yet: it does not mean low concern.
      </p>
    </section>
  );
}
