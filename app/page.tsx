import { connection } from "next/server";
import { Suspense } from "react";
import { Main, PageHeader } from "@/components/layout";
import { KlIdleFigureSummary } from "@/components/kl-figure/kl-idle-figure";
import { PtpIdleFigureSummary } from "@/components/ptp-figure/ptp-idle-figure";
import { OverviewDashboard } from "@/components/portfolio/overview-dashboard";
import { OverviewFilters } from "@/components/portfolio/overview-filters";
import { requireUser } from "@/lib/auth/session";
import { figuresFrom } from "@/lib/figures";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { getActionRows } from "@/lib/db/actions";
import { getFigureRows } from "@/lib/db/content-edits";
import { getParcels } from "@/lib/db/parcels";
import { describeParcels } from "@/lib/estimates";
import { buildOverviewParcels, distinctValues } from "@/lib/overview";

// Overview (tickets 14 and 29; ARCHITECTURE.md §10.2, §10.3). The server loads
// the parcels and the action tracker's saved rows and runs the engine for each
// parcel; the client filters and summarises them as the URL filters change.

export default async function OverviewPage() {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const [parcels, savedActions, figureRows] = await Promise.all([getParcels(), getActionRows(), getFigureRows()]);
  // The learning figures' rows are edited in the app from ticket 40.
  const figures = figuresFrom(figureRows);
  const overview = buildOverviewParcels(parcels, SCORING_CONFIG, savedActions);
  const states = distinctValues(parcels, "state");
  const ministries = distinctValues(parcels, "ministry");
  // The filters only need the fields they match on.
  const filterable = overview.map(({ id, state, district, ministry, utilisation, flags, outcome }) => ({
    id,
    state,
    district,
    ministry,
    utilisation,
    flags,
    outcome,
  }));
  const stateWord = states.length === 1 ? "state or federal territory" : "states and federal territories";

  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Portfolio" }, { label: "Overview" }]}
        title="Overview"
        intro={`${describeParcels(parcels)} of federal land, across ${states.length} ${stateWord}.`}
        meta={
          <>
            Scoring configuration <strong>{SCORING_CONFIG.version}</strong> (illustrative, unvalidated).
          </>
        }
        action={
          <Suspense>
            <OverviewFilters parcels={filterable} states={states} ministries={ministries} />
          </Suspense>
        }
      />
      <Suspense>
        <OverviewDashboard parcels={overview} />
      </Suspense>
      {/* Ticket 33 (D24): the Kuala Lumpur idle-land figure, for learning only, apart from the synthetic dashboard. */}
      <KlIdleFigureSummary figure={figures.kl} />
      {/* Ticket 34 (D24): the PTP idle-land figure by state, for learning only. */}
      <PtpIdleFigureSummary figure={figures.ptp} />
    </Main>
  );
}
