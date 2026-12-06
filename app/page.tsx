import { connection } from "next/server";
import { Suspense } from "react";
import { Main, PageHeader, Stepper } from "@/components/layout";
import { OverviewDashboard } from "@/components/portfolio/overview-dashboard";
import { requireUser } from "@/lib/auth/session";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { getActionRows } from "@/lib/db/actions";
import { getParcels } from "@/lib/db/parcels";
import { buildOverviewParcels, distinctValues, overviewIntro } from "@/lib/overview";

// Overview (tickets 14 and 29; ARCHITECTURE.md §10.2, §10.3). The server loads
// the parcels and the action tracker's saved rows and runs the engine for each
// parcel; the client filters and summarises them as the URL filters change.

export default async function OverviewPage() {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const [parcels, savedActions] = await Promise.all([getParcels(), getActionRows()]);
  const overview = buildOverviewParcels(parcels, SCORING_CONFIG, savedActions);

  return (
    <>
      <Stepper states={["current", "todo", "todo", "todo", "todo", "todo"]} />
      <Main>
        <PageHeader
          breadcrumb={[{ label: "Portfolio" }, { label: "Overview" }]}
          title="Overview"
          intro={overviewIntro(parcels)}
          meta={
            <>
              Scoring configuration <strong>{SCORING_CONFIG.version}</strong> (illustrative, unvalidated).
            </>
          }
        />
        <Suspense>
          <OverviewDashboard
            parcels={overview}
            states={distinctValues(parcels, "state")}
            ministries={distinctValues(parcels, "ministry")}
          />
        </Suspense>
      </Main>
    </>
  );
}
