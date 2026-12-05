import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Main, PageHeader, Stepper } from "@/components/layout";
import { LandRegister } from "@/components/register/land-register";
import { requireUser } from "@/lib/auth/session";
import { getParcels } from "@/lib/db/parcels";
import { distinctValues } from "@/lib/overview";
import { buildRegisterParcels } from "@/lib/register";

export const metadata: Metadata = { title: "Land register" };

// Land register (ticket 15; ARCHITECTURE.md §10.2). The server loads the
// parcels and runs the engine for each; the client filters them, and shows the
// selected parcel's evidence, as the URL changes.

export default async function LandRegisterPage() {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const parcels = await getParcels();

  return (
    <>
      <Stepper states={["done", "current", "todo", "todo", "todo", "todo"]} />
      <Main>
        <PageHeader
          breadcrumb={[{ label: "Portfolio" }, { label: "Land register" }]}
          title="Land register"
          intro="Search and filter synthetic parcels. Select a parcel to review its evidence, sources and verification status."
        />
        <Suspense>
          <LandRegister
            parcels={buildRegisterParcels(parcels)}
            states={distinctValues(parcels, "state")}
            ministries={distinctValues(parcels, "ministry")}
          />
        </Suspense>
      </Main>
    </>
  );
}
