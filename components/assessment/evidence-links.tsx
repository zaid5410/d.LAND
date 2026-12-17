import Link from "next/link";
import { documentHref } from "@/lib/documents";
import { formatDate } from "@/lib/format";
import type { EvidenceRef } from "@/lib/assessment";

/**
 * Each link is at least 24 by 24 px (WCAG 2.2, 2.5.8 Target Size). In the
 * narrow evidence column a download link wraps under its ID, and smaller links
 * would then sit too close together (found by ticket 43's production check).
 */
const TARGET = "inline-block min-h-6 min-w-6 leading-6";

/**
 * The evidence a check or rating cites. Each ID links to the parcel's evidence
 * in the land register, and carries its description for screen readers and as
 * a tooltip. An item a land report linked to a document (ticket 43) also
 * links to that version's download.
 */
export function EvidenceLinks({ parcelId, evidence }: { parcelId: string; evidence: readonly EvidenceRef[] }) {
  if (evidence.length === 0) return <span className="text-muted">None cited</span>;
  return (
    <span className="inline-flex flex-wrap gap-x-1.5">
      {evidence.map((e, i) => {
        const text = e.description
          ? `${e.description} · ${e.source}${e.asOf ? `, as of ${formatDate(e.asOf)}` : ""}`
          : "not found in this parcel's evidence";
        return (
          <span key={`${e.id}-${i}`}>
            <Link href={`/land?parcel=${encodeURIComponent(parcelId)}`} title={text} className={TARGET}>
              {e.id}
              <span className="sr-only">: {text}</span>
            </Link>
            {e.document && (
              <>
                {" "}
                <a href={documentHref(e.document.id, e.document.version)} download data-testid="evidence-download" className={TARGET}>
                  (download<span className="sr-only"> version {e.document.version} of the document {e.id} cites</span>)
                </a>
              </>
            )}
            {i < evidence.length - 1 ? "," : ""}
          </span>
        );
      })}
    </span>
  );
}
