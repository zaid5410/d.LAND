import type { Metadata } from "next";
import { Main } from "@/components/layout";
import { Card, Pill, TableScroll } from "@/components/ui";
import { LESSONS, WEIGHTS } from "@/lib/mock-data";

export const metadata: Metadata = { title: "Method and limits" };

const UTILISATION = [
  ["Idle", "no active use"],
  ["Underutilised", "partial or low-intensity use"],
  ["Utilised", "in active public use"],
  ["Unknown", "not yet validated"],
];
const PATHWAYS = [
  ["Retain", "keep for current or strategic use"],
  ["Repurpose", "change to a different public use"],
  ["Lease / shared use", "share or lease while keeping ownership"],
  ["Consider disposal", "examine release of the land"],
  ["Further review", "blocked, unresolved, tied or low-scoring"],
];
const GATES = [
  { n: "Gate 1", q: "Is it permissible?", d: "Ownership, title conditions, statutory powers, planning, environment, rights and encroachment. Pass, fail, unknown or not applicable, each with evidence. Any fail restricts; any unknown requires verification." },
  { n: "Gate 2", q: "Is it worthwhile and deliverable?", d: "Eligible options only. Five weighted dimensions rated 0–5. Any unknown rating means no total is calculated. Compared with retain as the baseline." },
  { n: "Gate 3", q: "Who can authorise it?", d: "Lead and consulted agencies, required approvals, next action and review date. Advisory only; real authorisation happens outside the prototype." },
];

function Terms({ title, items }: { title: string; items: string[][] }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-[15px] font-bold">{title}</h3>
      <dl className="flex flex-col gap-2 text-sm">
        {items.map(([t, d]) => (
          <div key={t}>
            <dt className="inline font-semibold">{t}</dt> <dd className="inline text-body">· {d}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="list-disc pl-[18px] text-sm leading-relaxed text-body">
      {items.map((x) => <li key={x}>{x}</li>)}
    </ul>
  );
}

export default function MethodPage() {
  return (
    <Main>
      <div className="flex max-w-[820px] flex-col gap-2">
        <h1 className="text-3xl font-bold leading-tight tracking-tight text-navy">Method and limitations</h1>
        <p className="text-base leading-relaxed text-body">
          d.LAND tests a governance and decision-making concept for idle and underutilised federal land. It is not a land
          register, a valuation tool or an approval system. Every suggestion is advisory and needs human review.
        </p>
      </div>

      <Card aria-labelledby="tax-h" className="flex flex-col gap-4 p-5">
        <h2 id="tax-h" className="text-xl font-bold text-navy">Taxonomy</h2>
        <p className="text-sm text-muted">
          Proposed demonstration categories, not an approved official taxonomy. What a parcel is used for today is kept separate from what is suggested for it.
        </p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-5">
          <Terms title="Observed utilisation (fact)" items={UTILISATION} />
          <Terms title="Suggested pathway (advisory output)" items={PATHWAYS} />
        </div>
      </Card>

      <Card aria-labelledby="gates-h" className="flex flex-col gap-4 p-5">
        <h2 id="gates-h" className="text-xl font-bold text-navy">Three gates, applied to each option</h2>
        <ol className="flex flex-wrap items-stretch gap-3">
          {GATES.map((g, i) => (
            <li key={g.n} className="contents">
              {i > 0 && (
                <span aria-hidden="true" className="flex items-center text-unknown">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
                </span>
              )}
              <div className="flex flex-[1_1_280px] flex-col gap-2 rounded-[10px] border border-line p-4">
                <span className="text-xs font-bold uppercase tracking-wider text-teal-ink">{g.n}</span>
                <strong className="text-base">{g.q}</strong>
                <span className="text-sm leading-relaxed text-body">{g.d}</span>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <div className="flex flex-wrap items-start gap-6">
        <Card aria-labelledby="w-h" className="min-w-0 flex-[3_1_480px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-2.5 pt-5">
            <h2 id="w-h" className="text-xl font-bold text-navy">Gate 2 weights</h2>
            <Pill tone="warn">Version 2026-12-demo-1 · illustrative, unvalidated</Pill>
          </div>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="px-5 py-2.5 font-semibold">Dimension</th>
                <th scope="col" className="px-5 py-2.5 text-right font-semibold">Weight</th>
              </tr>
            </thead>
            <tbody>
              {WEIGHTS.map((w) => (
                <tr key={w.d} className="border-t border-line-soft">
                  <th scope="row" className="px-5 py-[11px] text-left font-medium">{w.d}</th>
                  <td className="px-5 py-[11px] text-right font-bold">{w.v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line-soft px-5 py-3.5 text-[13px] text-body">
            Score = sum of weight × rating ÷ 5. Climate is rated as resilience (higher is better), not hazard severity.
          </p>
        </Card>

        <Card aria-labelledby="b-h" className="flex min-w-0 flex-[2_1_320px] flex-col gap-3 p-5">
          <h2 id="b-h" className="text-xl font-bold text-navy">Bands and rules</h2>
          <ul className="flex flex-col gap-2 text-sm">
            <li className="flex items-center gap-2.5"><Pill tone="navy" className="min-w-[72px] text-center">High</Pill>75 to 100</li>
            <li className="flex items-center gap-2.5"><Pill tone="navySoft" className="min-w-[72px] text-center">Moderate</Pill>50 to under 75</li>
            <li className="flex items-center gap-2.5"><Pill tone="neutral" className="min-w-[72px] text-center">Low</Pill>under 50</li>
          </ul>
          <Bullets items={["Bands are demonstration values, not official thresholds.", "Ties, low scores and material trade-offs go to further review.", "Strategic retention is kept where justified.", "No irreversible action is based on scores alone."]} />
        </Card>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <Card aria-labelledby="src-h" className="flex min-w-0 flex-[1_1_420px] flex-col gap-2.5 p-5">
          <h2 id="src-h" className="text-xl font-bold text-navy">Data and provenance</h2>
          <Bullets items={["All 12 parcels, valuations and coordinates are synthetic.", "Every check and rating links to an evidence record with source and date.", "Missing facts show as “not recorded”, never as zero.", "Possible future official sources: JKPTG and JUPEM land records, satellite land-use layers, JPPH valuation benchmarks. Access is not assumed.", "The 3,483.05 ha figure from a 2025 parliamentary reply is context only and is not shown as a statistic."]} />
        </Card>
        <Card aria-labelledby="lim-h" className="flex min-w-0 flex-[1_1_420px] flex-col gap-2.5 p-5">
          <h2 id="lim-h" className="text-xl font-bold text-navy">Human oversight and limits</h2>
          <Bullets items={["Coded rules represent a proposed process; they are not legal authority.", "Roles shown are indicative, not a delegation of legal powers.", "Browser-saved edits are local to one device and are not an audit trail.", "No live cadastre, boundaries, AI, sign-in or real approvals.", "Jurisdiction and approvals must be confirmed for each real case."]} />
        </Card>
      </div>

      <Card aria-labelledby="les-h" className="overflow-hidden">
        <div className="flex flex-col gap-1 px-5 pb-2.5 pt-5">
          <h2 id="les-h" className="text-xl font-bold text-navy">How CPS-SC lessons shaped the design</h2>
          <span className="text-[13px] text-subtle">Intended SDG contributions: 11, 12, 13, 16 and 17. These are aims, not demonstrated impact.</span>
        </div>
        <TableScroll label="Lessons table, scrolls sideways on small screens">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="w-[45%] px-5 py-2.5 font-semibold">Lesson</th>
                <th scope="col" className="px-5 py-2.5 font-semibold">Where it appears in d.LAND</th>
              </tr>
            </thead>
            <tbody>
              {LESSONS.map((l) => (
                <tr key={l.a} className="border-t border-line-soft align-top">
                  <th scope="row" className="px-5 py-[11px] text-left font-medium">{l.a}</th>
                  <td className="px-5 py-[11px] text-body">{l.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Card>
    </Main>
  );
}
