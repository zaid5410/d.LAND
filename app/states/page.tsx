import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Main, PageHeader, Stepper } from "@/components/layout";
import { IdleByState, type StateSummaryParcel } from "@/components/states/idle-by-state";
import { ButtonLink } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { getParcels } from "@/lib/db/parcels";
import { distinctValues } from "@/lib/overview";

export const metadata: Metadata = { title: "Idle and underutilised land by state" };

// Idle and underutilised land by state (ticket 25; ARCHITECTURE.md §10.2, D20).
// For every signed-in user. The server loads the parcels; the client filters
// them by ministry and summarises them with summariseIdleByState as the URL
// changes.

export default async function StatesPage() {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const parcels = await getParcels();
  // Only the fields the summary needs are sent to the browser.
  const rows: StateSummaryParcel[] = parcels.map(({ id, state, district, ministry, utilisation, areaHa }) => ({
    id,
    state,
    district,
    ministry,
    utilisation,
    areaHa,
  }));

  return (
    <>
      <Stepper states={["current", "todo", "todo", "todo", "todo", "todo"]} />
      <Main>
        <PageHeader
          breadcrumb={[{ label: "Portfolio" }, { label: "By state" }]}
          title="Idle and underutilised land by state"
          intro={
            <>
              Synthetic federal parcels recorded as idle or underutilised, for each of the 16 states and federal
              territories. Calculated from the {parcels.length} synthetic parcels; figures are indicative.
            </>
          }
          action={
            <ButtonLink href="/land" variant="secondary">
              Open land register
            </ButtonLink>
          }
        />
        <Suspense>
          <IdleByState parcels={rows} ministries={distinctValues(parcels, "ministry")} />
        </Suspense>
      </Main>
    </>
  );
}
