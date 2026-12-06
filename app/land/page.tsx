import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Main, PageHeader } from "@/components/layout";
import { LandRegister } from "@/components/register/land-register";
import { requireUser } from "@/lib/auth/session";
import { getParcels } from "@/lib/db/parcels";
import { describeParcels } from "@/lib/estimates";
import { distinctValues } from "@/lib/overview";
import { buildRegisterParcels } from "@/lib/register";

export const metadata: Metadata = { title: "Land register" };

// Land register (tickets 15 and 30; ARCHITECTURE.md §10.1, §10.2). The server
// loads the parcels and runs the engine for each; the client filters and sorts
// them, and shows the selected parcel's evidence, as the URL changes.

export default async function LandRegisterPage() {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const parcels = await getParcels();

  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Portfolio" }, { label: "Land register" }]}
        title="Land register"
        intro={`Search, filter and sort all ${describeParcels(parcels)}. Filters and sorting are kept in the address, so a view can be shared.`}
      />
      <Suspense>
        <LandRegister
          parcels={buildRegisterParcels(parcels)}
          states={distinctValues(parcels, "state")}
          ministries={distinctValues(parcels, "ministry")}
        />
      </Suspense>
    </Main>
  );
}
