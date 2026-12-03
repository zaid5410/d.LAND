import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumb, Main, Stepper } from "@/components/layout";
import { ButtonLink, Card, TableScroll } from "@/components/ui";
import { getParcel } from "@/lib/db/parcels";
import { SCENARIO_ROWS } from "@/lib/mock-data";


export async function generateMetadata({ params }: PageProps<"/scenarios/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Scenario comparison ${id}` };
}

const HIGHLIGHTS = [
  { label: "Highest eligible score", value: "Repurpose · 79", note: "+30 points over retain" },
  { label: "Main trade-off", value: "RM 3.8 m capital", note: "Funding unconfirmed for the top option" },
  { label: "Most flexible", value: "Retain", note: "But keeps RM 86,000 a year of holding cost with no service" },
];

const UNCERTAINTIES = [
  { t: "Flood exposure", d: "Low today. A worse rating would reduce the sustainability score for all build options." },
  { t: "Funding", d: "If capital is not confirmed by 31 Mar 2027, lease / shared use becomes the stronger deliverable option." },
  { t: "Service demand", d: "A new school in the district could reverse the case for releasing this site." },
];

const COLS = [
  { kicker: "Baseline", name: "Retain", cls: "bg-navy-soft text-navy" },
  { kicker: "Suggested for review", name: "Repurpose: community hub", cls: "bg-teal-soft text-teal-ink" },
  { kicker: "Alternative", name: "Lease / shared use", cls: "bg-canvas text-navy" },
  { kicker: "Restricted", name: "Consider disposal", cls: "bg-[#f6f0ef] text-[#6e1414]" },
];

export default async function ScenariosPage({ params }: PageProps<"/scenarios/[id]">) {
  const { id: requestedId } = await params;
  // Unknown parcel IDs show the not-found page (ARCHITECTURE.md §10.1).
  const parcel = await getParcel(requestedId);
  if (!parcel) notFound();
  // Until ticket 17 builds this screen from the engine, the body is the
  // mockup's one worked comparison, for DL-SEL-001.
  const id = parcel.id;
  if (id !== "DL-SEL-001") notFound();

  return (
    <>
      <Stepper states={["done", "done", "done", "current", "todo", "todo"]} />
      <Main>
        <Breadcrumb items={[{ label: "Land register", href: "/land" }, { label: id, href: `/assessment/${id}` }, { label: "Scenario comparison" }]} />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-navy">Scenario comparison · {id}</h1>
            <p className="text-[15px] text-muted">Each option against retain (status quo). Costs are indicative and modelled; they are not realised savings.</p>
          </div>
          <ButtonLink href={`/assessment/${id}`} variant="secondary">Back to decision matrix</ButtonLink>
        </div>

        <section aria-label="Comparison highlights" className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
          {HIGHLIGHTS.map((h) => (
            <div key={h.label} className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-white p-[18px]">
              <span className="text-[13px] font-semibold text-muted">{h.label}</span>
              <span className="text-[22px] font-bold text-navy">{h.value}</span>
              <span className="text-[13px] text-subtle">{h.note}</span>
            </div>
          ))}
        </section>

        <Card aria-labelledby="cmp-h" className="overflow-hidden">
          <h2 id="cmp-h" className="px-5 pb-2.5 pt-[18px] text-lg font-bold text-navy">Side-by-side comparison</h2>
          <TableScroll label="Scenario table, scrolls sideways on small screens">
            <table className="w-full min-w-[900px] table-fixed border-collapse text-sm">
              <thead>
                <tr className="text-left align-bottom">
                  <th scope="col" className="w-[18%] bg-canvas px-5 py-3 font-semibold text-body">Measure</th>
                  {COLS.map((c) => (
                    <th key={c.name} scope="col" className={`px-3.5 py-3 ${c.cls}`}>
                      <div className="flex flex-col gap-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider">{c.kicker}</span>
                        <span className="text-[15px] font-bold">{c.name}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SCENARIO_ROWS.map((r) => (
                  <tr key={r.m} className="border-t border-line-soft align-top">
                    <th scope="row" className="px-5 py-3 text-left font-semibold text-body">{r.m}</th>
                    <td className="px-3.5 py-3">{r.a}</td>
                    <td className="bg-[#f7fcfb] px-3.5 py-3 font-medium">{r.b}</td>
                    <td className="px-3.5 py-3">{r.c}</td>
                    <td className="bg-[#fbf8f8] px-3.5 py-3 text-[#5f6875]">{r.d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <p className="border-t border-line-soft px-5 py-3.5 text-[13px] text-subtle">
            Consider disposal is blocked at Gate 1 (title condition reserves the land for educational and community purposes), so it has no score or cost appraisal. Non-monetised impacts are listed separately and never converted to money.
          </p>
        </Card>

        <Card aria-labelledby="unc-h" className="flex flex-col gap-3 p-5">
          <h2 id="unc-h" className="text-lg font-bold text-navy">Future uncertainties to watch</h2>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3 text-sm">
            {UNCERTAINTIES.map((u) => (
              <li key={u.t} className="flex flex-col gap-1 rounded-lg bg-canvas px-3.5 py-3">
                <strong>{u.t}</strong>
                <span className="text-body">{u.d}</span>
              </li>
            ))}
          </ul>
          <div className="pt-1">
            <ButtonLink href="/actions">Record next action</ButtonLink>
          </div>
        </Card>
      </Main>
    </>
  );
}
