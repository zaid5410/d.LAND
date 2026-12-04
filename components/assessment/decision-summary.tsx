import { ButtonLink, Pill, type Tone } from "@/components/ui";
import type { DecisionSummary as Summary } from "@/lib/assessment";
import type { RiskKind } from "@/lib/overview";

const FLAG_TONE: Readonly<Record<RiskKind, Tone>> = {
  restricted: "fail",
  verification_required: "unknown",
  no_eligible_options: "fail",
  missing_evidence: "unknown",
  tie: "info",
  low_score: "info",
  material_trade_off: "info",
  no_baseline: "neutral",
};

function List({ title, items, dark }: { title: string; items: readonly string[]; dark?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className={`text-[15px] font-bold ${dark ? "text-teal-mist" : "text-navy"}`}>{title}</h3>
      <ul className={`list-disc pl-[18px] ${dark ? "text-line-soft" : "text-body"}`}>
        {items.map((x, i) => (
          <li key={`${x}-${i}`}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The parcel's decision summary (§8.5): the option suggested for review, or
 * further review with its flags. Every line comes from the engine's rationale
 * or the option's own data.
 */
export function DecisionSummary({ parcelId, summary }: { parcelId: string; summary: Summary }) {
  if (summary.kind === "suggested") {
    return (
      <section aria-labelledby="sum-h" className="on-dark flex flex-col gap-[18px] rounded-card bg-navy p-6 text-white">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-bold uppercase tracking-wider text-teal-mist">Decision summary</span>
          <h2 id="sum-h" className="text-2xl font-bold">{summary.heading}</h2>
          <p className="text-[15px] text-on-dark">{summary.lead}</p>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-5 text-sm leading-relaxed">
          <List dark title="Rationale" items={summary.rationale} />
          <List dark title="Uncertainties" items={summary.uncertainties} />
          <List dark title="Review triggers" items={summary.reviewTriggers} />
        </div>
        <p className="rounded-control bg-navy-600 px-3 py-2.5 text-[13px] text-line-soft">
          Advisory only. This suggestion authorises nothing. Decisions rest with the agencies named in Gate 3.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <ButtonLink href={`/scenarios/${parcelId}`} variant="inverse">Compare scenarios</ButtonLink>
          <ButtonLink href="/actions">Record next action</ButtonLink>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="sum-h" className="flex flex-col gap-[18px] rounded-card border-2 border-navy bg-white p-6">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-bold uppercase tracking-wider text-muted">Decision summary</span>
        <h2 id="sum-h" className="text-2xl font-bold text-navy">{summary.heading}</h2>
        {summary.flags.length > 0 && (
          <ul aria-label="Review flags" className="flex flex-wrap gap-1.5">
            {summary.flags.map((f) => (
              <li key={f.kind}>
                <Pill tone={FLAG_TONE[f.kind]}>{f.label}</Pill>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-5 text-sm leading-relaxed">
        <List title="Rationale" items={summary.rationale} />
        <List title="Review triggers" items={summary.reviewTriggers} />
      </div>
      <p className="rounded-control bg-canvas px-3 py-2.5 text-[13px] text-body">
        Advisory only. No irreversible action may be based on scores. Nothing here is suggested until the flags above are resolved.
      </p>
      <div className="flex flex-wrap gap-2.5">
        <ButtonLink href="/actions">Record next action</ButtonLink>
        <ButtonLink href="/land" variant="secondary">Back to register</ButtonLink>
      </div>
    </section>
  );
}
