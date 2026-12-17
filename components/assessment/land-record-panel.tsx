import type { ReactNode } from "react";
import { ButtonLink, Callout, Card, Pill, TableScroll } from "@/components/ui";
import type { LandRecordView } from "@/lib/land-records/compare";

// The Land record (mock MyLAND) panel on the assessment page (ticket 44;
// ARCHITECTURE.md §10.10, D30). A server component: the record was fetched on
// the server for this request. It is shown BESIDE the parcel's facts and never
// copied into them; each difference is named in words and marked "Differs",
// never by colour alone.

export interface LandRecordPanelProps {
  parcelId: string;
  view: LandRecordView;
  isAdmin: boolean;
}

const HEADING = "Land record (mock MyLAND)";

function Message({ children }: { children: ReactNode }) {
  return <p className="text-[15px] text-body" data-testid="land-record-message">{children}</p>;
}

export function LandRecordPanel({ parcelId, view, isAdmin }: LandRecordPanelProps) {
  const editHref = `/admin/parcels/${encodeURIComponent(parcelId)}/edit`;
  return (
    <section aria-labelledby="land-record-heading" className="flex flex-col gap-4" data-testid="land-record">
      <div className="flex flex-col gap-1.5">
        <h2 id="land-record-heading" className="text-h3 font-semibold text-navy">
          {HEADING}
        </h2>
        <p className="text-[15px] text-body">
          An <strong>invented sample record</strong> from a mock source inside d.LAND, looked up by the parcel&apos;s reference each time
          this page loads. d.LAND is not connected to the MyLAND system: that waits for the owner&apos;s decision on real data (D26).
          Nothing here is copied into the parcel.
        </p>
      </div>

      {view.kind === "estimated" && (
        <Message>An estimated lot has no land record: it is a share of a learning figure&apos;s totals, not a lot.</Message>
      )}
      {view.kind === "none" && (
        <Message>
          No land record reference is set for this parcel.
          {isAdmin && (
            <>
              {" "}
              An administrator sets one on the{" "}
              <a href={editHref} className="font-semibold text-teal-ink underline">
                Facts tab
              </a>
              .
            </>
          )}
        </Message>
      )}
      {view.kind === "not_found" && (
        <Message>
          The mock source holds no land record with the reference <strong data-testid="land-record-ref">{view.reference}</strong>. Check
          the reference on the parcel&apos;s Facts tab.
        </Message>
      )}
      {view.kind === "unavailable" && (
        <Callout tone="neutral" role={null}>
          The land record <strong data-testid="land-record-ref">{view.reference}</strong> could not be read just now. The rest of this page
          is not affected. Reload the page to try again.
        </Callout>
      )}
      {view.kind === "found" && (
        <Card aria-label={`Land record ${view.reference}`} className="flex flex-col gap-4 p-5">
          <p className="text-[15px] text-ink">
            Reference <strong data-testid="land-record-ref">{view.reference}</strong>
          </p>
          {view.differences.length === 0 ? (
            <p className="text-[15px] text-body" data-testid="land-record-differences">
              The parcel&apos;s district, area and title status agree with the land record.
            </p>
          ) : (
            <div className="flex flex-col gap-2" data-testid="land-record-differences">
              <p className="text-[15px] font-semibold text-ink">
                {view.differences.length === 1 ? "1 difference" : `${view.differences.length} differences`} from the land record:
              </p>
              <ul className="flex list-disc flex-col gap-0.5 pl-[18px] text-[15px] text-body">
                {view.differences.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
              <p className="text-[13px] text-muted">
                The parcel keeps its own facts. To make it agree, an administrator edits the parcel, which is logged like any edit.
              </p>
              {isAdmin && (
                <div>
                  <ButtonLink href={editHref} variant="secondary">
                    Edit parcel facts
                  </ButtonLink>
                </div>
              )}
            </div>
          )}
          <TableScroll label={`Parcel facts and land record ${view.reference}`}>
            <table className="w-full min-w-[560px] border-collapse text-sm" data-testid="land-record-table">
              <caption className="sr-only">The parcel&apos;s facts beside land record {view.reference}, with each difference marked</caption>
              <thead>
                <tr className="bg-canvas text-left text-body">
                  <th scope="col" className="w-[18%] px-3 py-2.5 font-semibold">Fact</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">This parcel</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Land record</th>
                  <th scope="col" className="w-[14%] px-3 py-2.5 font-semibold">Agrees</th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((row) => (
                  <tr key={row.label} className="border-t border-line-soft align-top">
                    <th scope="row" className="px-3 py-2.5 text-left font-semibold text-ink">{row.label}</th>
                    <td className="px-3 py-2.5 text-ink">{row.parcel}</td>
                    <td className="px-3 py-2.5 text-ink">{row.record}</td>
                    <td className="px-3 py-2.5">
                      {row.differs ? <Pill tone="fail">Differs</Pill> : <Pill tone="pass">Agrees</Pill>}
                    </td>
                  </tr>
                ))}
                {view.details.map((detail) => (
                  <tr key={detail.label} className="border-t border-line-soft align-top">
                    <th scope="row" className="px-3 py-2.5 text-left font-semibold text-ink">{detail.label}</th>
                    <td className="px-3 py-2.5 text-muted">Not held by d.LAND</td>
                    <td className="px-3 py-2.5 text-ink">{detail.value}</td>
                    <td className="px-3 py-2.5 text-muted">Not compared</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      )}
    </section>
  );
}
