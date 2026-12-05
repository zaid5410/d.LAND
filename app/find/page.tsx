import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { getParcels } from "@/lib/db/parcels";
import { findDestination } from "@/lib/find";

export const metadata: Metadata = { title: "Find a parcel" };

// "Find a parcel" (ticket 27, D23; ARCHITECTURE.md §10.2). The top bar's search
// sends its text here as ?q=. This page shows nothing: it goes to the parcel's
// assessment when one parcel matches, or to the land register filtered by the
// text when several (or none) do (lib/find.ts).

export default async function FindPage({ searchParams }: PageProps<"/find">) {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const { q } = await searchParams;
  const text = typeof q === "string" ? q : Array.isArray(q) ? (q[0] ?? "") : "";
  redirect(findDestination(await getParcels(), text));
}
