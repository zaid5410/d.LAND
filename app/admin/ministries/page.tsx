import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LandByMinistry, type MinistrySummaryParcel } from "@/components/admin/land-by-ministry";
import { Main, PageHeader } from "@/components/layout";
import { ButtonLink } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getParcels } from "@/lib/db/parcels";
import { distinctValues } from "@/lib/overview";

export const metadata: Metadata = { title: "Land by ministry" };

// Land summary by ministry (ticket 24; ARCHITECTURE.md §10.2, D20).
// Administrators only: a signed-in non-admin gets the not-found page
// (requireAdmin()), so the route is not advertised. The server loads the
// parcels; the client filters them by state and summarises them with
// summariseByMinistry as the URL changes.

export default async function AdminMinistriesPage() {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const parcels = await getParcels();
  // Only the fields the summary needs are sent to the browser.
  const rows: MinistrySummaryParcel[] = parcels.map(({ id, state, district, ministry, utilisation, areaHa }) => ({
    id,
    state,
    district,
    ministry,
    utilisation,
    areaHa,
  }));

  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Administration" }, { label: "Land by ministry" }]}
        title="Land by ministry"
        intro={
          <>
            How many synthetic federal parcels each ministry holds, and their area, split by observed utilisation.
            Calculated from the {parcels.length} synthetic parcels; figures are indicative.
          </>
        }
        action={
          <ButtonLink href="/land" variant="secondary">
            Open land register
          </ButtonLink>
        }
      />
      <Suspense>
        <LandByMinistry parcels={rows} states={distinctValues(parcels, "state")} />
      </Suspense>
    </Main>
  );
}
