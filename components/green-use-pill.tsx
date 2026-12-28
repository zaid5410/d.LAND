import { Pill } from "@/components/ui";
import { GREEN_USE_FIELD_LABEL } from "@/lib/green-use";

/**
 * An option's green or interim use, beside its pathway name (ticket 47, D33).
 * Shows nothing without a label: that means nobody has labelled the option.
 * Neutral, so it never reads as a passed check or a high score. It may wrap, to
 * fit a narrow column.
 */
export function GreenUsePill({ label }: { label: string | null }) {
  if (label === null) return null;
  return (
    <Pill tone="neutral" className="relative whitespace-normal!">
      <span className="sr-only">{GREEN_USE_FIELD_LABEL}: </span>
      {label}
    </Pill>
  );
}
