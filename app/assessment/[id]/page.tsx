import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DecisionSummary } from "@/components/assessment/decision-summary";
import { Gate1Table } from "@/components/assessment/gate1-table";
import { Gate2Scorecard } from "@/components/assessment/gate2-scorecard";
import { Gate3Panel } from "@/components/assessment/gate3-panel";
import { OptionPicker, type PickerOption } from "@/components/assessment/option-picker";
import { Breadcrumb, Main, Stepper } from "@/components/layout";
import { ButtonLink } from "@/components/ui";
import { buildAssessmentView, GATE1_STATUS_LABELS, type AssessmentView } from "@/lib/assessment";
import { requireUser } from "@/lib/auth/session";
import { getParcel } from "@/lib/db/parcels";

// Assessment screen (ticket 16; ARCHITECTURE.md §8, §10.2, D8). The server
// loads one parcel and runs the engine; every option's Gate 1–3 detail is
// rendered here, and the client OptionPicker chooses which one is shown.

export async function generateMetadata({ params }: PageProps<"/assessment/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Decision matrix ${id}` };
}

function pickerOptions(view: AssessmentView): PickerOption[] {
  return view.options.map((o) => ({
    id: o.id,
    label: o.label,
    detail: o.detail,
    isSuggested: o.isSuggested,
    gate2Summary: o.gate2Summary,
    gate1Status: o.gate1.status,
    gate1Label: GATE1_STATUS_LABELS[o.gate1.status],
    band: o.gate2.status === "complete" ? o.gate2.band : null,
  }));
}

export default async function AssessmentPage({ params }: PageProps<"/assessment/[id]">) {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  const { id } = await params;
  // Reads the database per request. Unknown parcel IDs show the not-found page (§10.1).
  const parcel = await getParcel(id);
  if (!parcel) notFound();
  const view = buildAssessmentView(parcel);
  const furtherReview = view.outcome === "further_review";

  const panels = Object.fromEntries(
    view.options.map((o) => [
      o.id,
      <>
        <Gate1Table parcelId={view.parcelId} option={o} />
        <Gate2Scorecard
          parcelId={view.parcelId}
          option={o}
          others={view.options.filter((x) => x.id !== o.id)}
          bandsText={view.bandsText}
        />
        <Gate3Panel option={o} />
      </>,
    ]),
  );

  return (
    <>
      <Stepper
        states={furtherReview ? ["done", "done", "current", "hold", "todo", "todo"] : ["done", "done", "current", "current", "todo", "todo"]}
        holdLabel="further review"
      />
      <Main>
        <Breadcrumb items={[{ label: "Land register", href: "/land" }, { label: view.parcelId }, { label: "Decision matrix" }]} />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-navy">Decision matrix · {view.parcelId}</h1>
            <p className="text-[15px] text-muted">
              {view.facts} · Scoring config <span data-testid="scoring-version">{view.scoringVersion}</span>
            </p>
          </div>
          {!furtherReview && (
            <ButtonLink href={`/scenarios/${view.parcelId}`} variant="secondary">
              Compare scenarios
            </ButtonLink>
          )}
        </div>

        {view.blockedAlert && (
          <div className="flex items-start gap-3.5 rounded-[10px] border border-red-line bg-red-soft px-5 py-4 text-[#6e1414]">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-px flex-none">
              <circle cx="12" cy="12" r="10" />
              <path d="m4.9 4.9 14.2 14.2" />
            </svg>
            <div className="flex flex-col gap-1 text-[15px]">
              <strong>{view.blockedAlert.heading}</strong>
              <ul aria-label="Blocking checks" className="flex list-disc flex-col gap-0.5 pl-[18px] text-sm">
                {view.blockedAlert.items.map((x, i) => (
                  <li key={`${x}-${i}`}>{x}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {view.options.length === 0 ? (
          <p className="rounded-[10px] border border-line bg-white p-5 text-sm text-body">No options recorded for this parcel.</p>
        ) : (
          <Suspense>
            <OptionPicker key={view.parcelId} options={pickerOptions(view)} defaultOptionId={view.defaultOptionId} panels={panels} />
          </Suspense>
        )}

        <DecisionSummary parcelId={view.parcelId} summary={view.summary} />
      </Main>
    </>
  );
}
