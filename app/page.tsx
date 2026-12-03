import Link from "next/link";
import { ClearFiltersLink, FilterBar } from "@/components/filter-bar";
import { SchematicMap } from "@/components/schematic-map";
import { Main, PageHeader, Stepper } from "@/components/layout";
import { ButtonLink, Card, Pill } from "@/components/ui";
import { PATHWAY_BREAKDOWN, RISK_FLAGS, TILES } from "@/lib/mock-data";

export default function OverviewPage() {
  return (
    <>
      <Stepper states={["current", "todo", "todo", "todo", "todo", "todo"]} />
      <Main>
        <PageHeader
          title="Federal land portfolio overview"
          intro={
            <>
              Figures are calculated from the 12 synthetic parcels and the filters below. Scoring configuration{" "}
              <strong>2026-12-demo-1</strong> (illustrative, unvalidated).
            </>
          }
          action={<ButtonLink href="/land">Open land register</ButtonLink>}
        />

        <FilterBar idPrefix="f" countText="Showing 12 of 12 parcels" extra={<ClearFiltersLink href="/" />} />

        <section aria-label="Key figures" className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
          {TILES.map((t) => (
            <div key={t.label} className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-white p-[18px]">
              <span className="text-[13px] font-semibold text-muted">{t.label}</span>
              <span className="text-[28px] font-bold tracking-tight text-navy">{t.value}</span>
              <span className="text-xs text-subtle">{t.note}</span>
            </div>
          ))}
        </section>

        <div className="flex flex-wrap gap-6">
          <Card aria-labelledby="map-h" className="flex min-w-0 flex-[3_1_520px] flex-col gap-3 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="map-h" className="text-lg font-bold text-navy">Schematic location preview</h2>
              <span className="text-xs text-subtle">Not to scale · illustrative points, not parcel boundaries</span>
            </div>
            <SchematicMap />
          </Card>

          <Card aria-labelledby="path-h" className="flex min-w-0 flex-[2_1_340px] flex-col gap-4 p-5">
            <div className="flex flex-col gap-1">
              <h2 id="path-h" className="text-lg font-bold text-navy">Provisional pathway breakdown</h2>
              <p className="text-[13px] text-subtle">
                Advisory classification of 12 parcels. Further review covers blocked, unresolved, tied or low-scoring cases.
              </p>
            </div>
            <ul className="flex flex-col gap-3.5">
              {PATHWAY_BREAKDOWN.map((p) => (
                <li key={p.label} className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-sm">
                    <span className="font-semibold">{p.label}</span>
                    <span>{p.count} of 12</span>
                  </div>
                  <div aria-hidden="true" className="h-3 overflow-hidden rounded-md bg-line-soft">
                    <div className={`h-3 rounded-md ${p.color}`} style={{ width: `${(p.count / 12) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="rounded-lg bg-canvas px-3 py-2.5 text-[13px] text-body">
              Ready for review: <strong>6</strong> · Further review: <strong>6</strong>. Counts reconcile to the 12 parcels shown.
            </p>
          </Card>
        </div>

        <Card aria-labelledby="risk-h" className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="risk-h" className="text-lg font-bold text-navy">Risk flags needing attention</h2>
            <span className="text-[13px] text-subtle">6 flags across 6 parcels</span>
          </div>
          <ul className="flex flex-col">
            {RISK_FLAGS.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft py-3">
                <Pill tone={f.tone} className="min-w-[150px] text-center">{f.kind}</Pill>
                <span className="min-w-[110px] text-sm font-semibold">{f.id}</span>
                <span className="flex-[1_1_320px] text-sm text-body">{f.text}</span>
                <Link href={f.href} className="text-sm font-semibold">{f.link}</Link>
              </li>
            ))}
          </ul>
        </Card>
      </Main>
    </>
  );
}
