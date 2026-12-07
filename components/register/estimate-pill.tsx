import { Pill } from "@/components/ui";
import { ESTIMATE_LABEL } from "@/lib/estimates";

/** Marks an estimated lot (ticket 36, D25) wherever a parcel is listed. */
export function EstimatePill({ className = "" }: { className?: string }) {
  return (
    <Pill tone="neutral" className={className}>
      {ESTIMATE_LABEL}
    </Pill>
  );
}
