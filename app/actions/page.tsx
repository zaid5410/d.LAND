import type { Metadata } from "next";
import { connection } from "next/server";
import { ActionTracker } from "@/components/actions/action-tracker";
import { ResetButton } from "@/components/actions/reset-button";
import { Main, PageHeader, Stepper } from "@/components/layout";
import { Callout, Card } from "@/components/ui";
import { buildTrackerRows, editedSummary } from "@/lib/action-tracker";
import { requireUser } from "@/lib/auth/session";
import { getActionChanges, getActionRows } from "@/lib/db/actions";
import { getParcels } from "@/lib/db/parcels";

export const metadata: Metadata = { title: "Action tracker" };

// Action tracker (ticket 18; ARCHITECTURE.md §10.4). The server shows each
// parcel's saved row, or its computed default; edits and resets go through
// the Server Actions in ./actions.ts, which refresh this page.

export default async function ActionsPage() {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const [parcels, saved, changes] = await Promise.all([getParcels(), getActionRows(), getActionChanges()]);
  const rows = buildTrackerRows(parcels, saved, changes);

  return (
    <>
      <Stepper states={["done", "done", "done", "done", "current", "current"]} />
      <Main>
        <PageHeader
          breadcrumb={[{ label: "Follow-up" }, { label: "Action tracker" }]}
          title="Action tracker"
          intro="Simulated next actions, responsibilities and review triggers for each parcel. No real approval is recorded here."
          action={<ResetButton />}
        />
        <Callout tone="info" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <strong>Shared with everyone signed in.</strong>
          <span>
            Saved edits show who made them. This is a change log, not an official record.{" "}
            <span data-testid="edited-summary">{editedSummary(rows)}</span>.
          </span>
        </Callout>

        <Card aria-label="Actions" className="overflow-hidden">
          <ActionTracker rows={rows} />
        </Card>
      </Main>
    </>
  );
}
