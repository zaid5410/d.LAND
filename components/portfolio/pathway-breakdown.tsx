import Link from "next/link";
import { Card } from "@/components/ui";
import { pathwayBars } from "@/lib/overview";
import type { PortfolioSummary } from "@/lib/portfolio";
import type { Outcome } from "@/lib/types";

const BAR: Readonly<Record<Outcome, string>> = {
  retain: "bg-path-retain",
  repurpose: "bg-path-repurpose",
  lease_shared: "bg-path-lease",
  consider_disposal: "bg-path-disposal",
  further_review: "bg-path-review",
};

/**
 * Suggested pathway (ticket 29): parcels by the option suggested for review,
 * one bar per outcome scaled to the largest. The counts are text; the bars
 * are decoration.
 */
export function PathwayBreakdown({ summary, registerHref }: { summary: PortfolioSummary; registerHref: string }) {
  return (
    <Card aria-labelledby="path-h" className="flex min-w-0 flex-col gap-3.5 p-4 sm:p-6">
      <div className="flex flex-col gap-0.5">
        <h2 id="path-h" className="text-lg font-bold text-navy">
          Suggested pathway
        </h2>
        <p className="text-[13px] text-muted">Parcels by the option suggested for review</p>
      </div>
      <ul className="flex flex-col gap-3">
        {pathwayBars(summary).map((bar) => (
          <li
            key={bar.outcome}
            className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[150px_1fr_36px]"
          >
            <span>{bar.label}</span>
            <span
              aria-hidden="true"
              className="order-3 col-span-2 flex h-2.5 overflow-hidden rounded bg-line-soft sm:order-none sm:col-span-1 sm:h-3.5"
            >
              <span className={`rounded ${BAR[bar.outcome]}`} style={{ width: `${bar.pct}%` }} />
            </span>
            <strong className="text-right tabular-nums">{bar.count}</strong>
          </li>
        ))}
      </ul>
      <Link href={registerHref} className="text-sm font-semibold">
        See these parcels in the register<span aria-hidden="true">&nbsp;→</span>
      </Link>
    </Card>
  );
}
