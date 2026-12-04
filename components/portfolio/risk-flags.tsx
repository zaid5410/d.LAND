import Link from "next/link";
import { Card, Pill, type Tone } from "@/components/ui";
import { RISK_KIND_LABELS, type RiskItem, type RiskKind } from "@/lib/overview";

const TONE: Readonly<Record<RiskKind, Tone>> = {
  restricted: "fail",
  verification_required: "unknown",
  no_eligible_options: "fail",
  missing_evidence: "info",
  tie: "info",
  low_score: "info",
  material_trade_off: "info",
  no_baseline: "info",
};

/** Risk flags for the parcels shown, each linking to the parcel's assessment. */
export function RiskFlags({ items, places }: { items: readonly RiskItem[]; places: ReadonlyMap<string, string> }) {
  const parcelCount = new Set(items.map((i) => i.parcelId)).size;
  return (
    <Card aria-labelledby="risk-h" className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="risk-h" className="text-lg font-bold text-navy">
          Risk flags needing attention
        </h2>
        <span className="text-[13px] text-muted">
          {items.length} {items.length === 1 ? "flag" : "flags"} across {parcelCount}{" "}
          {parcelCount === 1 ? "parcel" : "parcels"}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="border-t border-line-soft py-3 text-sm text-body">No risk flags for the parcels shown.</p>
      ) : (
        <ul className="flex flex-col">
          {items.map((f) => (
            <li
              key={`${f.parcelId}-${f.kind}`}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft py-3"
            >
              <Pill tone={TONE[f.kind]} className="min-w-[150px] text-center">
                {RISK_KIND_LABELS[f.kind]}
              </Pill>
              <span className="min-w-[110px] text-sm font-semibold">{f.parcelId}</span>
              <span className="flex-[1_1_320px] text-sm text-body">
                {places.get(f.parcelId)} · {f.text}
              </span>
              <Link href={`/assessment/${f.parcelId}`} className="text-sm font-semibold">
                View assessment<span className="sr-only"> for {f.parcelId}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
