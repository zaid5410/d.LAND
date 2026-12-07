import "server-only";
import type { NavCounts } from "../navigation";
import { query } from "./client";

// The counts the sidebar shows (ticket 27): parcels in the register (archived
// ones left out, ticket 39) and, for administrators only, accounts waiting for
// activation. Two small counts, so the layout does not load every parcel on
// every page.

/**
 * The sidebar's counts. The pending-account count is read only for an
 * administrator, and is null for everyone else.
 */
export async function getNavCounts(isAdmin: boolean): Promise<NavCounts> {
  const [parcels] = await query<{ n: number }>("SELECT count(*)::int AS n FROM parcels WHERE archived_at IS NULL");
  if (!isAdmin) return { parcels: parcels?.n ?? null, pendingAccounts: null };
  const [pending] = await query<{ n: number }>("SELECT count(*)::int AS n FROM users WHERE status = 'pending'");
  return { parcels: parcels?.n ?? null, pendingAccounts: pending?.n ?? null };
}
