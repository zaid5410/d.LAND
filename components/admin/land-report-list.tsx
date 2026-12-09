import { Pill } from "@/components/ui";
import { CHECK_STATUS_LABELS } from "@/lib/assessment";
import { PATHWAY_LABELS } from "@/lib/decision-engine";
import { DOCUMENT_KIND_LABELS, documentHref } from "@/lib/documents";
import { formatDate, formatTimestamp } from "@/lib/format";
import type { StoredLandReport } from "@/lib/land-report";
import type { Parcel } from "@/lib/types";

// Earlier land reports on the report page (ticket 43; ARCHITECTURE.md §10.9).
// Read-only, newest first. A report is never changed or deleted: one that was
// undone from the parcel's history says so, with who undid it and when. Each
// cited document links to that version's download.

export function LandReportList({ reports, parcel }: { reports: readonly StoredLandReport[]; parcel: Parcel }) {
  if (reports.length === 0) {
    return (
      <p className="text-[15px] text-body" data-testid="no-reports">
        No land reports yet.
      </p>
    );
  }
  const optionName = (id: string) => {
    const option = parcel.options.find((o) => o.id === id);
    return option ? `${PATHWAY_LABELS[option.pathway]} (${id})` : `${id} (no longer an option)`;
  };
  return (
    <ol className="flex flex-col gap-4" aria-label="Earlier land reports">
      {reports.map((r) => (
        <li key={r.id} className="flex flex-col gap-3 rounded-card border border-line p-4" data-testid="land-report">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-ink">Inspection of {formatDate(r.report.inspectionDate)}</h3>
            {r.status.state === "in_effect" ? (
              <Pill tone="pass">In effect</Pill>
            ) : (
              <Pill tone="neutral">Undone</Pill>
            )}
          </div>
          <p className="text-[13px] text-muted" data-testid="report-meta">
            Submitted {r.submittedBy === null ? "" : `by ${r.submittedBy}, `}
            {formatTimestamp(r.submittedAt, true)}
            {r.submittedBy === null ? ", submitter not recorded" : ""}.
            {r.status.state === "undone" && (
              <span data-testid="report-undone">
                {" "}
                Undone on {formatTimestamp(r.status.at, true)}
                {r.status.by === null ? ", editor not recorded" : ` by ${r.status.by}`}: the checks and evidence it set were put back.
              </span>
            )}
          </p>
          <p className="text-[13px] text-body">
            <span className="font-semibold">Applies to:</span> {r.report.optionIds.map(optionName).join("; ")}
          </p>
          <ul className="flex flex-col gap-2">
            {r.report.findings.map((f) => (
              <li key={f.criterion} className="flex flex-col gap-1 text-[13px]">
                <p className="text-body">
                  <span className="font-semibold text-ink">{f.criterion}:</span> {CHECK_STATUS_LABELS[f.status]} — {f.reason}
                </p>
                {f.citations.length > 0 && (
                  <ul className="flex list-disc flex-col gap-0.5 pl-5 text-body">
                    {f.citations.map((c) => (
                      <li key={`${c.documentId}:${c.version}`}>
                        <a href={documentHref(c.documentId, c.version)} className="font-semibold text-teal-ink underline" download>
                          “{c.title}”, version {c.version}
                        </a>{" "}
                        <span className="text-muted">({DOCUMENT_KIND_LABELS[c.kind]})</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
