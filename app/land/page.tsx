import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/components/filter-bar";
import { ButtonLink, Card, Main, PageTitle, Pill, Stepper, TableScroll } from "@/components/ui";
import { EVIDENCE_SEL_001, PARCELS, UTILISATION_TONE } from "@/lib/mock-data";

export const metadata: Metadata = { title: "Land register" };

const FACTS = [
  ["Area", "4.2 ha"],
  ["Observed utilisation", "Idle since 2021"],
  ["Title status", "Registered, Federal Lands Commissioner"],
  ["Annual holding cost", "RM 86,000 (synthetic)"],
  ["Indicative value", "RM 18.5 million (synthetic, not a JPPH valuation)"],
  ["Location", "Illustrative point only"],
];

export default function LandRegisterPage() {
  return (
    <>
      <Stepper states={["done", "current", "todo", "todo", "todo", "todo"]} />
      <Main>
        <PageTitle
          title="Land register"
          intro="Search and filter synthetic parcels. Select a parcel to review its evidence, sources and verification status."
        />
        <FilterBar
          idPrefix="r"
          withSearch
          countText="12 of 12 parcels"
          extra={
            <Link href="/land/no-results" className="text-sm font-semibold">
              Preview a search with no matches
            </Link>
          }
        />

        <div className="flex flex-wrap items-start gap-6">
          <Card aria-label="Parcel list" className="min-w-0 flex-[999_1_560px] overflow-hidden">
            <TableScroll label="Parcel table, scrolls sideways on small screens">
              <table className="w-full min-w-[700px] border-collapse text-sm">
                <caption className="px-4 py-3.5 text-left text-[13px] text-subtle">
                  12 synthetic parcels · area in hectares · suggested pathway is advisory
                </caption>
                <thead>
                  <tr className="bg-canvas text-left text-body">
                    <th scope="col" className="px-4 py-2.5 font-semibold">Parcel</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">State · district</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Ministry</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Area (ha)</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Utilisation</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Suggested pathway</th>
                  </tr>
                </thead>
                <tbody>
                  {PARCELS.map((p, i) => (
                    <tr key={p.id} className={`border-t border-line-soft ${i === 0 ? "bg-teal-wash" : ""}`}>
                      <th scope="row" className="whitespace-nowrap px-4 py-3 text-left font-semibold">
                        {p.href ? (
                          <Link href={p.href} aria-current={i === 0 ? "true" : undefined} className="text-navy">
                            {p.id}
                          </Link>
                        ) : (
                          <span className="text-navy">{p.id}</span>
                        )}
                      </th>
                      <td className="px-3 py-3">{p.state} · {p.district}</td>
                      <td className="px-3 py-3">{p.ministry}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{p.areaHa}</td>
                      <td className="px-3 py-3"><Pill tone={UTILISATION_TONE[p.utilisation]} className="font-semibold">{p.utilisation}</Pill></td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold">{p.pathway}</span>
                          {p.flag && <span className="text-xs text-warn-ink">{p.flag}</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </Card>

          <aside aria-labelledby="sel-h" className="flex min-w-0 flex-[1_1_360px] flex-col gap-4 rounded-[10px] border border-teal bg-white p-5">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-ink">Selected parcel</span>
              <h2 id="sel-h" className="text-[22px] font-bold text-navy">DL-SEL-001</h2>
              <p className="text-sm text-body">Petaling, Selangor · Ministry of Education (KPM)</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {FACTS.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-semibold text-subtle">{k}</dt>
                  <dd className="mt-0.5">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-col gap-1 rounded-lg bg-teal-wash px-3.5 py-3 text-sm text-teal-ink">
              <strong>Verification status: evidence recorded for all Gate 1 checks</strong>
              <span>4 options assessed · 3 eligible · 1 restricted (consider disposal)</span>
            </div>
            <div className="flex flex-col gap-2.5">
              <h3 className="text-[15px] font-bold text-navy">Evidence (5)</h3>
              <ul className="flex flex-col gap-2.5">
                {EVIDENCE_SEL_001.map((e) => (
                  <li key={e.id} className="flex flex-col gap-1 rounded-lg border border-line-soft px-3 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold">{e.id} · {e.title}</span>
                      <Pill tone="amber" className="text-[11px]">Synthetic</Pill>
                    </div>
                    <span className="text-[13px] text-muted">{e.source} · as of {e.date}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap gap-2.5 [&>a]:flex-[1_1_140px]">
              <ButtonLink href="/assessment/DL-SEL-001">Assess options</ButtonLink>
              <ButtonLink href="/scenarios/DL-SEL-001" variant="secondary">Compare scenarios</ButtonLink>
            </div>
          </aside>
        </div>
      </Main>
    </>
  );
}
