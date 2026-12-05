import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getParcels } from "@/lib/db/parcels";
import { findParcelHref } from "@/lib/find-parcel";

// "Find a parcel" (ticket 27, D23). The top bar's search form sends its text
// here as ?q=; this page shows nothing and redirects: to the parcel's
// assessment when one parcel matches, otherwise to the land register filtered
// by the state or the text (lib/find-parcel.ts).

export default async function FindParcelPage({ searchParams }: PageProps<"/find">) {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  const { q } = await searchParams;
  const parcels = await getParcels();
  redirect(findParcelHref(parcels, Array.isArray(q) ? q[0] : q));
}
