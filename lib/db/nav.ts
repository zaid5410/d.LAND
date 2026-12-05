import "server-only";
import { query } from "./client";

// Counts shown beside items in the side navigation (ticket 27; ARCHITECTURE.md
// §10.2): the number of parcels beside "Land register", and, for
// administrators only, the accounts waiting for activation beside "Accounts".

/** The number of parcels, and, when `withPendingAccounts`, of accounts waiting for activation. */
export async function getNavCounts(
  withPendingAccounts: boolean,
): Promise<{ parcels: number; pendingAccounts: number | null }> {
  const [row] = await query<{ parcels: number; pending: number | null }>(
    withPendingAccounts
      ? `SELECT (SELECT count(*) FROM parcels)::int AS parcels,
                (SELECT count(*) FROM users WHERE status = 'pending')::int AS pending`
      : `SELECT (SELECT count(*) FROM parcels)::int AS parcels, NULL::int AS pending`,
  );
  return { parcels: row?.parcels ?? 0, pendingAccounts: row?.pending ?? null };
}
