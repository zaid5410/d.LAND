import Link from "next/link";
import { Card } from "@/components/ui";
import type { NextStep } from "@/lib/overview";

/**
 * "Next steps to review" (ticket 29): the four prompts approved on the canvas,
 * each a count for the parcels shown with a link to the matching view. Cards
 * from 640 px (artboard 1); a list of whole-row links below it (artboard 2).
 */
export function NextSteps({ steps }: { steps: readonly NextStep[] }) {
  return (
    <Card aria-labelledby="next-h" className="flex flex-col gap-3.5 p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="next-h" className="text-lg font-bold text-navy sm:text-xl">
          Next steps to review
        </h2>
        <span className="text-[13px] text-muted max-sm:hidden">Built from the engine&apos;s results for the parcels shown</span>
      </div>

      {/* From 640 px: one card per prompt. */}
      <ol className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 max-sm:hidden">
        {steps.map((step) => (
          <li
            key={step.id}
            data-testid={`next-${step.id}`}
            className="flex flex-col gap-1.5 rounded-card border border-line bg-canvas p-4"
          >
            <span className="text-2xl font-bold text-navy tabular-nums">{step.value}</span>
            <span className="text-sm text-body">{step.text}</span>
            {step.href && (
              <Link href={step.href} className="mt-auto pt-1 text-sm font-semibold">
                {step.linkText} <span aria-hidden="true">→</span>
              </Link>
            )}
          </li>
        ))}
      </ol>

      {/* Below 640 px: a list of rows, each a link where there is something to show. */}
      <ol className="flex flex-col sm:hidden">
        {steps.map((step) => {
          const content = (
            <>
              <strong className="min-w-[52px] text-lg text-navy tabular-nums">{step.value}</strong>
              <span className="flex-1 text-sm">{step.shortText}</span>
            </>
          );
          return (
            <li key={step.id} data-testid={`next-mobile-${step.id}`} className="border-t border-line-soft">
              {step.href ? (
                <Link href={step.href} className="flex min-h-[52px] items-center gap-3 text-ink no-underline">
                  {content}
                  <span aria-hidden="true" className="text-teal">
                    ›
                  </span>
                </Link>
              ) : (
                <div className="flex min-h-[52px] items-center gap-3">{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
