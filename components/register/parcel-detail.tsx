import type { ReactNode, Ref } from "react";
import { ButtonLink } from "@/components/ui";
import { NOT_RECORDED, formatHectares, formatMyr } from "@/lib/format";
import { OUTCOME_LABELS } from "@/lib/overview";
import { estimateNote } from "@/lib/estimates";
import { verificationText, type RegisterParcel } from "@/lib/register";
import { EvidenceList } from "./evidence-list";
import { UtilisationPill } from "./parcel-table";
import { EstimatePill } from "./estimate-pill";

/** A money fact with its caveat, or "Not recorded" alone when the value is missing. */
function money(value: number | null, caveat: string) {
  if (value === null) return NOT_RECORDED;
  return (
    <>
      {formatMyr(value)} <span className="text-muted">({caveat})</span>
    </>
  );
}

/**
 * The selected parcel's facts, suggested pathway, verification status and
 * evidence (tickets 15 and 30).
 */
export function ParcelDetail({ parcel, headingRef }: { parcel: RegisterParcel; headingRef?: Ref<HTMLHeadingElement> }) {
  const verification = verificationText(parcel.verification);
  // Amber when something still needs verifying; a restricted option alone is a settled result.
  const status = parcel.verification;
  const needsWork =
    status.optionCount === 0 || status.verificationRequired.length > 0 || status.checksWithoutEvidence > 0;
  const facts: [string, ReactNode][] = [
    ["Area", formatHectares(parcel.areaHa)],
    ["Observed utilisation", <UtilisationPill key="u" utilisation={parcel.utilisation} />],
    ["Title status", parcel.titleStatus ?? NOT_RECORDED],
    ["Annual holding cost", money(parcel.annualHoldingCostMyr, "synthetic")],
    ["Indicative value", money(parcel.indicativeValueMyr, "synthetic, not a JPPH valuation")],
    ["Location", parcel.hasLocation ? "Illustrative point only" : NOT_RECORDED],
  ];

  return (
    <aside
      aria-labelledby="sel-h"
      className="flex min-w-0 flex-[1_1_280px] flex-col gap-4 rounded-panel border border-teal bg-white p-5"
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-bold uppercase tracking-wider text-teal-ink">Selected parcel</span>
        <h2 id="sel-h" ref={headingRef} tabIndex={-1} className="text-[22px] font-bold text-navy">
          {parcel.id}
        </h2>
        <p className="text-sm text-body">
          {parcel.district}, {parcel.state} · {parcel.ministry}
        </p>
        {parcel.estimateOf !== null && (
          <div className="flex flex-col items-start gap-1.5">
            <EstimatePill />
            <p className="text-[13px] text-muted">{estimateNote(parcel.estimateOf)}</p>
          </div>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs font-semibold text-muted">{k}</dt>
            <dd className="mt-0.5">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-1 rounded-control bg-info-soft px-3.5 py-3 text-sm text-info-ink">
        {parcel.outcome === "further_review" ? (
          <>
            <strong>Further review needed</strong>
            <span>No option can be suggested yet. The assessment shows what is missing.</span>
          </>
        ) : (
          <>
            <strong>Suggested for review: {OUTCOME_LABELS[parcel.outcome]}</strong>
            <span>Indicative / modelled. A human decision is still needed at Gate 3.</span>
          </>
        )}
      </div>
      <div
        className={`flex flex-col gap-1 rounded-control px-3.5 py-3 text-sm ${
          needsWork ? "bg-amber-soft text-amber-ink" : "bg-teal-wash text-teal-ink"
        }`}
      >
        <strong>{verification.heading}</strong>
        <span>{verification.detail}</span>
      </div>
      <EvidenceList evidence={parcel.evidence} headingId="evidence-h" />
      <div className="flex flex-wrap gap-2.5 [&>a]:flex-[1_1_140px]">
        <ButtonLink href={`/assessment/${parcel.id}`}>Assess options</ButtonLink>
        <ButtonLink href={`/scenarios/${parcel.id}`} variant="secondary">
          Compare scenarios
        </ButtonLink>
      </div>
    </aside>
  );
}
