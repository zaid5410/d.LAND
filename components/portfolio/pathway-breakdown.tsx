import Link from "next/link";
import { Card, PATHWAY_BG } from "@/components/ui";
import { OUTCOME_LABELS } from "@/lib/overview";
import { OUTCOMES, type PortfolioSummary } from "@/lib/portfolio";

/**
 * "Suggested pathway" (ticket 29): parcels by the option suggested for review,
 * as bars on one scale (the largest count fills the bar), each with its count
 * in text. The counts always sum to the parcels shown.
 */
export function PathwayBreakdown({ summary, registerHref }: { summary: PortfolioSummary; registerHref: string }) {
  const total = summary.parcelCount;
  const largest = Math.max(0, ...OUTCOMES.map((o) => summary.pathwayBreakdown[o]));
  return (
    <Card aria-labelledby="path-h" className="flex min-w-0 flex-col gap-3.5 p-4 sm:p-6">
      <div className="flex flex-col gap-0.5">
        <h2 id="path-h" className="text-lg font-bold text-navy">
          Suggested pathway
        </h2>
        <span className="text-[13px] text-muted">Parcels by the option suggested for review</span>
      </div>
      <ul className="flex flex-col gap-3">
        {OUTCOMES.map((outcome) => {
          const count = summary.pathwayBreakdown[outcome];
          return (
            <li
              key={outcome}
              data-testid={`pathway-${outcome}`}
              className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[150px_1fr_36px]"
            >
              <span>{OUTCOME_LABELS[outcome]}</span>
              <strong className="text-right tabular-nums sm:order-3">
                {count}
                <span className="sr-only"> of {total}</span>
              </strong>
              <span
                aria-hidden="true"
                className="col-span-2 flex h-2.5 overflow-hidden rounded-[4px] bg-line-soft sm:order-2 sm:col-span-1 sm:h-3.5"
              >
                <span className={`rounded-[4px] ${PATHWAY_BG[outcome]}`} style={{ width: `${largest === 0 ? 0 : (count / largest) * 100}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
      <Link href={registerHref} className="text-sm font-semibold">
        See these parcels in the register <span aria-hidden="true">→</span>
      </Link>
    </Card>
  );
}
