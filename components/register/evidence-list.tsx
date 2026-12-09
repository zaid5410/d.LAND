import { Pill } from "@/components/ui";
import { documentHref } from "@/lib/documents";
import { formatDate } from "@/lib/format";
import type { Evidence } from "@/lib/types";

/** A parcel's evidence records, each with its source and date (ARCHITECTURE.md §10.2). */
export function EvidenceList({ evidence, headingId }: { evidence: readonly Evidence[]; headingId: string }) {
  return (
    <div className="flex flex-col gap-2.5">
      <h3 id={headingId} className="text-[15px] font-bold text-navy">
        Evidence ({evidence.length})
      </h3>
      {evidence.length === 0 ? (
        <p className="text-sm text-body">No evidence recorded for this parcel.</p>
      ) : (
        <ul aria-labelledby={headingId} className="flex flex-col gap-2.5">
          {evidence.map((e) => (
            <li key={e.id} className="flex flex-col gap-1 rounded-control border border-line-soft px-3 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold">
                  {e.id} · {e.description}
                </span>
                {e.synthetic && (
                  <Pill tone="unknown" className="text-[11px]">
                    Synthetic
                  </Pill>
                )}
              </div>
              <span className="text-[13px] text-muted">
                {e.source} · {e.asOf ? `as of ${formatDate(e.asOf)}` : "date not recorded"}
              </span>
              {e.documentId !== undefined && e.documentVersion !== undefined && (
                // Ticket 43: an item a land report added links to the document version it cites.
                <a href={documentHref(e.documentId, e.documentVersion)} download className="text-[13px] font-semibold text-teal-ink underline">
                  Download version {e.documentVersion}
                  <span className="sr-only"> of the document {e.id} cites</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
