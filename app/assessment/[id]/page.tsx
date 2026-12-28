import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DecisionSummary } from "@/components/assessment/decision-summary";
import { Gate1Table } from "@/components/assessment/gate1-table";
import { Gate2Scorecard } from "@/components/assessment/gate2-scorecard";
import { Gate3Panel } from "@/components/assessment/gate3-panel";
import { LandRecordPanel } from "@/components/assessment/land-record-panel";
import { OptionPicker, type PickerOption } from "@/components/assessment/option-picker";
import { ScreeningPanel } from "@/components/assessment/screening-panel";
import { DocumentsSection } from "@/components/documents/documents-section";
import { Main, PageHeader, Stepper } from "@/components/layout";
import { ButtonLink, Callout, EmptyNote } from "@/components/ui";
import { buildAssessmentView, GATE1_STATUS_LABELS, type AssessmentView } from "@/lib/assessment";
import { requireUser } from "@/lib/auth/session";
import { EstimatePill } from "@/components/register/estimate-pill";
import { getParcelDocuments } from "@/lib/db/documents";
import { getParcel } from "@/lib/db/parcels";
import { toDocumentView } from "@/lib/documents";
import { estimateNote } from "@/lib/estimates";
import { buildLandRecordView } from "@/lib/land-records/compare";
import { lookUpLandRecord } from "@/lib/land-records/server";
import { formatTimestamp } from "@/lib/format";
import { screeningCoverage } from "@/lib/screening";

// Assessment screen (ticket 16; ARCHITECTURE.md §8, §10.2, D8). The server
// loads one parcel and runs the engine; every option's Gate 1–3 detail is
// rendered here, and the client OptionPicker chooses which one is shown.
// Ticket 42 adds the parcel's Documents section below the decision summary
// (§10.9, D29): everyone sees and downloads them, administrators also upload,
// archive and restore. Ticket 44 adds the Land record (mock MyLAND) panel
// above it (§10.10, D30): the record is looked up here, on the server, for
// each request, and shown beside the parcel's facts without being copied.
// Ticket 45 adds the Carbon and climate screening panel above that (§10.11,
// D31): evidence to read beside the sustainability rating, never a score.

export async function generateMetadata({ params }: PageProps<"/assessment/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Decision matrix ${id}` };
}

function pickerOptions(view: AssessmentView): PickerOption[] {
  return view.options.map((o) => ({
    id: o.id,
    label: o.label,
    greenUse: o.greenUse,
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
  const user = await requireUser();
  const { id } = await params;
  // Reads the database per request. Unknown parcel IDs show the not-found page (§10.1).
  const parcel = await getParcel(id);
  if (!parcel) notFound();
  const view = buildAssessmentView(parcel);
  const documents = await getParcelDocuments(parcel.id);
  // An estimated lot never has a reference (validateParcels), so it is never looked up.
  const landRecord = buildLandRecordView(
    parcel,
    parcel.landRecordRef === undefined ? null : await lookUpLandRecord(parcel.landRecordRef),
  );
  const formatTime = (iso: string) => formatTimestamp(iso, true);
  const coverage = screeningCoverage(parcel).text;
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
          screeningCoverage={coverage}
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
        <PageHeader
          breadcrumb={[{ label: "Portfolio" }, { label: "Land register", href: "/land" }, { label: view.parcelId }]}
          title={`Decision matrix · ${view.parcelId}`}
          badge={parcel.estimateOf === undefined ? undefined : <EstimatePill />}
          intro={
            parcel.estimateOf === undefined ? (
              view.facts
            ) : (
              <>
                {view.facts}
                <span className="mt-1 block text-[13px] text-muted" data-testid="estimate-note">
                  {estimateNote(parcel.estimateOf)}
                </span>
              </>
            )
          }
          meta={
            <>
              Scoring config <span data-testid="scoring-version">{view.scoringVersion}</span>
            </>
          }
          action={
            furtherReview && user.role !== "admin" ? undefined : (
              <div className="flex flex-wrap gap-3">
                {/* Administrators correct a parcel's facts (ticket 37, D27). */}
                {user.role === "admin" && (
                  <ButtonLink href={`/admin/parcels/${view.parcelId}/edit`} variant="secondary">
                    Edit parcel
                  </ButtonLink>
                )}
                {!furtherReview && (
                  <ButtonLink href={`/scenarios/${view.parcelId}`} variant="secondary">
                    Compare scenarios
                  </ButtonLink>
                )}
              </div>
            )
          }
        />

        {view.blockedAlert && (
          <Callout tone="danger" role={null} className="flex items-start gap-3.5 px-5 py-4">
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
          </Callout>
        )}

        {view.options.length === 0 ? (
          <EmptyNote>No options recorded for this parcel.</EmptyNote>
        ) : (
          <Suspense>
            <OptionPicker key={view.parcelId} options={pickerOptions(view)} defaultOptionId={view.defaultOptionId} panels={panels} />
          </Suspense>
        )}

        <DecisionSummary parcelId={view.parcelId} summary={view.summary} />

        <ScreeningPanel parcel={parcel} isAdmin={user.role === "admin"} />

        <LandRecordPanel parcelId={view.parcelId} view={landRecord} isAdmin={user.role === "admin"} />

        <DocumentsSection
          parcelId={view.parcelId}
          isAdmin={user.role === "admin"}
          active={documents.active.map((d) => toDocumentView(d, formatTime))}
          archived={documents.archived.map((d) => toDocumentView(d, formatTime))}
          total={documents.total}
        />
      </Main>
    </>
  );
}
