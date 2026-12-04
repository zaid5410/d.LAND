import type { Metadata } from "next";
import { connection } from "next/server";
import { AccountTable } from "@/components/admin/account-table";
import { AdminNav } from "@/components/admin/admin-nav";
import { Main, PageHeader } from "@/components/layout";
import { Card } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { listAccounts } from "@/lib/db/user-admin";
import { accountsSummary, buildAccountRows } from "@/lib/user-admin";

export const metadata: Metadata = { title: "Accounts" };

// Manage accounts (ticket 22; ARCHITECTURE.md §10.6). Administrators only: a
// signed-in non-admin gets the not-found page (requireAdmin()), so the route
// is not advertised. Changes go through the Server Actions in ./actions.ts,
// which check again and refresh this page.

export default async function AdminUsersPage() {
  // Signed-in, active administrators only (§10.6). Always first.
  const admin = await requireAdmin();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const rows = buildAccountRows(await listAccounts(), admin.id);

  return (
    <Main>
      <AdminNav />
      <PageHeader
        title="Accounts"
        intro="Activate new accounts, and disable, re-enable or change the role of existing ones. A password reset gives a temporary password to pass on in person."
      />
      <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[10px] bg-info-soft px-4 py-3 text-sm text-info-ink">
        <strong>Administrators only.</strong>
        <span>
          Accounts waiting for activation are listed first. <span data-testid="accounts-summary">{accountsSummary(rows)}</span>.
        </span>
      </div>
      <Card aria-label="Accounts" className="overflow-hidden">
        <AccountTable rows={rows} />
      </Card>
    </Main>
  );
}
