import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Main, PageHeader, Stepper } from "@/components/layout";
import { ColumnChoiceProvider } from "@/components/scenarios/column-choice";
import { EmissionsTable } from "@/components/scenarios/emissions-table";
import { ReductionsAndBenefits } from "@/components/scenarios/reductions-and-benefits";
import { ScenarioTable } from "@/components/scenarios/scenario-table";
import { ButtonLink, Callout, Card, EmptyNote, MetricTile } from "@/components/ui";
import { EMISSIONS_NOTE } from "@/lib/carbon";
import { requireUser } from "@/lib/auth/session";
import { getParcel } from "@/lib/db/parcels";
import { buildScenariosView, COST_BASIS } from "@/lib/scenarios";

// Scenarios screen (ticket 17; ARCHITECTURE.md §8.4, §10.2). The server loads
// one parcel and runs the engine once; every option is compared with the
// retain baseline through `vsBaseline`, and the client ColumnChoiceProvider
// holds which options every section shows. Ticket 46 adds the likely emissions
// (lib/carbon.ts), which the engine never reads.

export async function generateMetadata({ params }: PageProps<"/scenarios/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Scenario comparison ${id}` };
}

export default async function ScenariosPage({ params }: PageProps<"/scenarios/[id]">) {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  const { id } = await params;
  // Reads the database per request. Unknown parcel IDs show the not-found page (§10.1).
  const parcel = await getParcel(id);
  if (!parcel) notFound();
  const view = buildScenariosView(parcel);
  const furtherReview = view.outcome === "further_review";

  return (
    <>
      <Stepper
        states={furtherReview ? ["done", "done", "done", "hold", "todo", "todo"] : ["done", "done", "done", "current", "todo", "todo"]}
        holdLabel="further review"
      />
      <Main>
        <PageHeader
          breadcrumb={[
            { label: "Portfolio" },
            { label: "Land register", href: "/land" },
            { label: view.parcelId, href: `/assessment/${view.parcelId}` },
            { label: "Scenario comparison" },
          ]}
          title={`Scenario comparison · ${view.parcelId}`}
          intro={<>Each option against retain (status quo). Costs are {COST_BASIS}, not realised figures.</>}
          meta={
            <>
              {view.facts} · Scoring config <span data-testid="scoring-version">{view.scoringVersion}</span>
            </>
          }
          action={
            <ButtonLink href={`/assessment/${view.parcelId}`} variant="secondary">
              Back to decision matrix
            </ButtonLink>
          }
        />

        {view.baselineId === null && (
          <Callout tone="neutral" className="text-[15px]">
            <strong>No baseline.</strong> This parcel has no retain option, so its options cannot be compared with the status quo
            and no score differences are shown.
          </Callout>
        )}

        <section aria-label="Comparison highlights" className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
          {view.highlights.map((h) => (
            <MetricTile key={h.label} label={h.label} value={h.value} note={h.note} wrapValue />
          ))}
        </section>

        {view.columns.length === 0 ? (
          <EmptyNote>No options recorded for this parcel.</EmptyNote>
        ) : (
          <Suspense>
            <ColumnChoiceProvider key={view.parcelId} columns={view.columns} baselineId={view.baselineId}>
              <Card aria-labelledby="cmp-h" className="overflow-hidden">
                <h2 id="cmp-h" className="px-5 pb-2.5 pt-[18px] text-lg font-bold text-navy">
                  Side-by-side comparison
                </h2>
                <ScenarioTable />
                <div id="cmp-note" className="flex flex-col gap-1 border-t border-line-soft px-5 py-3.5 text-[13px] text-muted">
                  {view.blockedNotes.map((n) => (
                    <p key={n}>{n}</p>
                  ))}
                  <p>
                    Costs are {COST_BASIS} estimates, not realised figures. Non-monetised impacts are listed separately and never
                    converted to money.
                  </p>
                </div>
              </Card>

              <Card aria-labelledby="emi-h" className="overflow-hidden" data-testid="emissions">
                <div className="flex flex-col gap-1.5 px-5 pb-3 pt-[18px]">
                  <h2 id="emi-h" className="text-lg font-bold text-navy">
                    Likely emissions compared with retain
                  </h2>
                  <p id="emissions-note" className="text-sm text-body">
                    {EMISSIONS_NOTE} One-off and yearly figures are kept apart, and no figure is added to another.
                  </p>
                  <p className="text-sm">
                    <Link href={`/assessment/${view.parcelId}#screening`} className="font-semibold text-teal-ink underline">
                      Climate screening of {view.parcelId}
                    </Link>
                  </p>
                </div>
                <EmissionsTable parcelId={view.parcelId} />
              </Card>

              <ReductionsAndBenefits />
            </ColumnChoiceProvider>
          </Suspense>
        )}

        <Card aria-labelledby="unc-h" className="flex flex-col gap-3 p-5">
          <h2 id="unc-h" className="text-lg font-bold text-navy">
            Future uncertainties to watch
          </h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3 text-sm">
            {view.watch.map((w) => (
              <div key={w.title} className="flex flex-col gap-1.5 rounded-control bg-canvas px-3.5 py-3">
                <h3 className="font-bold text-navy">{w.title}</h3>
                <ul className="flex list-disc flex-col gap-0.5 pl-[18px] text-body">
                  {w.items.map((x, i) => (
                    <li key={`${x}-${i}`}>{x}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="pt-1">
            <ButtonLink href="/actions">Record next action</ButtonLink>
          </div>
        </Card>
      </Main>
    </>
  );
}
