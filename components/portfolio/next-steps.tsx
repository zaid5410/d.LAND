import Link from "next/link";
import { Card } from "@/components/ui";
import type { NextStep } from "@/lib/overview";

/**
 * "Next steps to review" (ticket 29): the four prompts approved on the
 * canvas, each counted over the parcels shown and linking to a view that
 * lists what it counts. Cards side by side on a desk; rows on a phone.
 */
export function NextSteps({ steps }: { steps: readonly NextStep[] }) {
  return (
    <Card aria-labelledby="next-h" className="flex flex-col gap-3.5 p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="next-h" className="text-lg font-bold text-navy sm:text-xl">
          Next steps to review
        </h2>
        <p className="text-[13px] text-muted">Built from the engine&rsquo;s results for the parcels shown</p>
      </div>
      <ol className="grid gap-0 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] sm:gap-3">
        {steps.map((step) => (
          <li
            key={step.key}
            data-testid={`next-${step.key}`}
            className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 border-t border-line-soft py-3 sm:flex sm:flex-col sm:gap-1.5 sm:rounded-[12px] sm:border sm:border-line sm:bg-canvas sm:p-4"
          >
            <span className="min-w-[52px] text-lg font-bold text-navy tabular-nums sm:text-2xl">{step.value}</span>
            <span className="text-sm text-body">{step.text}</span>
            <Link
              href={step.href}
              className="col-start-2 inline-flex min-h-6 items-center text-sm font-semibold sm:mt-auto"
            >
              {step.linkText}
              <span aria-hidden="true">&nbsp;→</span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
