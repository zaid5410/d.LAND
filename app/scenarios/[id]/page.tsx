import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Breadcrumb, Main, Stepper } from "@/components/layout";
import { ScenarioTable } from "@/components/scenarios/scenario-table";
import { ButtonLink, Card } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { getParcel } from "@/lib/db/parcels";
import { buildScenariosView, COST_BASIS } from "@/lib/scenarios";

// Scenarios screen (ticket 17; ARCHITECTURE.md §8.4, §10.2). The server loads
// one parcel and runs the engine once; every option is compared with the
// retain baseline through `vsBaseline`, and the client ScenarioTable chooses
// which option columns are shown.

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
        <Breadcrumb
          items={[
            { label: "Land register", href: "/land" },
            { label: view.parcelId, href: `/assessment/${view.parcelId}` },
            { label: "Scenario comparison" },
          ]}
        />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-navy">Scenario comparison · {view.parcelId}</h1>
            <p className="text-[15px] text-muted">
              Each option against retain (status quo). Costs are {COST_BASIS}, not realised figures.
            </p>
            <p className="text-[13px] text-subtle">
              {view.facts} · Scoring config <span data-testid="scoring-version">{view.scoringVersion}</span>
            </p>
          </div>
          <ButtonLink href={`/assessment/${view.parcelId}`} variant="secondary">
            Back to decision matrix
          </ButtonLink>
        </div>

        {view.baselineId === null && (
          <div role="note" className="rounded-[10px] border border-line bg-grey-soft px-5 py-4 text-[15px] text-body">
            <strong>No baseline.</strong> This parcel has no retain option, so its options cannot be compared with the status quo
            and no score differences are shown.
          </div>
        )}

        <section aria-label="Comparison highlights" className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
          {view.highlights.map((h) => (
            <div key={h.label} className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-white p-[18px]">
              <span className="text-[13px] font-semibold text-muted">{h.label}</span>
              <span className="text-[22px] font-bold text-navy">{h.value}</span>
              <span className="text-[13px] text-subtle">{h.note}</span>
            </div>
          ))}
        </section>

        {view.columns.length === 0 ? (
          <p className="rounded-[10px] border border-line bg-white p-5 text-sm text-body">No options recorded for this parcel.</p>
        ) : (
          <Card aria-labelledby="cmp-h" className="overflow-hidden">
            <h2 id="cmp-h" className="px-5 pb-2.5 pt-[18px] text-lg font-bold text-navy">
              Side-by-side comparison
            </h2>
            <Suspense>
              <ScenarioTable key={view.parcelId} columns={view.columns} baselineId={view.baselineId} />
            </Suspense>
            <div id="cmp-note" className="flex flex-col gap-1 border-t border-line-soft px-5 py-3.5 text-[13px] text-subtle">
              {view.blockedNotes.map((n) => (
                <p key={n}>{n}</p>
              ))}
              <p>
                Costs are {COST_BASIS} estimates, not realised figures. Non-monetised impacts are listed separately and never
                converted to money.
              </p>
            </div>
          </Card>
        )}

        <Card aria-labelledby="unc-h" className="flex flex-col gap-3 p-5">
          <h2 id="unc-h" className="text-lg font-bold text-navy">
            Future uncertainties to watch
          </h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3 text-sm">
            {view.watch.map((w) => (
              <div key={w.title} className="flex flex-col gap-1.5 rounded-lg bg-canvas px-3.5 py-3">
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
