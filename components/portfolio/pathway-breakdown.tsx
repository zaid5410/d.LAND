import { Card } from "@/components/ui";
import { OUTCOME_LABELS } from "@/lib/overview";
import { OUTCOMES, type PortfolioSummary } from "@/lib/portfolio";
import type { Outcome } from "@/lib/types";

const BAR: Readonly<Record<Outcome, string>> = {
  retain: "bg-path-retain",
  repurpose: "bg-path-repurpose",
  lease_shared: "bg-path-lease",
  consider_disposal: "bg-path-disposal",
  further_review: "bg-path-review",
};

export function PathwayBreakdown({ summary }: { summary: PortfolioSummary }) {
  const total = summary.parcelCount;
  const further = summary.pathwayBreakdown.further_review;
  return (
    <Card aria-labelledby="path-h" className="flex min-w-0 flex-[2_1_340px] flex-col gap-4 p-5">
      <div className="flex flex-col gap-1">
        <h2 id="path-h" className="text-lg font-bold text-navy">
          Provisional pathway breakdown
        </h2>
        <p className="text-[13px] text-muted">
          Advisory classification of {total} {total === 1 ? "parcel" : "parcels"}. Further review covers blocked,
          unresolved, tied or low-scoring cases.
        </p>
      </div>
      <ul className="flex flex-col gap-3.5">
        {OUTCOMES.map((outcome) => {
          const count = summary.pathwayBreakdown[outcome];
          return (
            <li key={outcome} className="flex flex-col gap-1.5">
              <div className="flex justify-between text-sm">
                <span className="font-semibold">{OUTCOME_LABELS[outcome]}</span>
                <span>
                  {count} of {total}
                </span>
              </div>
              <div aria-hidden="true" className="h-3 overflow-hidden rounded-control bg-line-soft">
                <div className={`h-3 rounded-control ${BAR[outcome]}`} style={{ width: `${total === 0 ? 0 : (count / total) * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="rounded-control bg-canvas px-3 py-2.5 text-[13px] text-body">
        Ready for review: <strong>{summary.readinessCount}</strong> · Further review: <strong>{further}</strong>. Counts
        reconcile to the {total} {total === 1 ? "parcel" : "parcels"} shown.
      </p>
    </Card>
  );
}
