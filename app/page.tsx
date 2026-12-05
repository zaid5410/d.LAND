import { connection } from "next/server";
import { Suspense } from "react";
import { Main, PageHeader, Stepper } from "@/components/layout";
import { OverviewDashboard } from "@/components/portfolio/overview-dashboard";
import { ButtonLink } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { getParcels } from "@/lib/db/parcels";
import { buildOverviewParcels, distinctValues } from "@/lib/overview";

// Overview (ticket 14; ARCHITECTURE.md §10.2). The server loads the parcels
// and runs the engine for each; the client filters and summarises them as the
// URL filters change.

export default async function OverviewPage() {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const parcels = await getParcels();
  const overview = buildOverviewParcels(parcels);

  return (
    <>
      <Stepper states={["current", "todo", "todo", "todo", "todo", "todo"]} />
      <Main>
        <PageHeader
          breadcrumb={[{ label: "Portfolio" }, { label: "Overview" }]}
          title="Federal land portfolio overview"
          intro={
            <>
              Figures are calculated from the {parcels.length} synthetic parcels and the filters below. Scoring
              configuration <strong>{SCORING_CONFIG.version}</strong> (illustrative, unvalidated).
            </>
          }
          action={<ButtonLink href="/land">Open land register</ButtonLink>}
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
