import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ParcelEditor, type Choice, type HistoryRow } from "@/components/admin/parcel-editor";
import { Main, PageHeader } from "@/components/layout";
import { EstimatePill } from "@/components/register/estimate-pill";
import { ButtonLink, Callout } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { MINISTRIES } from "@/lib/config/ministries";
import { getParcelForEdit, type ParcelChange } from "@/lib/db/parcel-edits";
import { formatTimestamp } from "@/lib/format";
import { UTILISATION_LABELS } from "@/lib/overview";
import { CHANGE_EVENT_LABELS, factsToForm, sameFacts } from "@/lib/parcel-edit";
import { UTILISATIONS } from "@/lib/validation";

// Edit a parcel's facts (ticket 37; ARCHITECTURE.md §10.7, D27).
// Administrators only: a signed-in non-admin gets the not-found page
// (requireAdmin()), and so does an unknown parcel ID. Changes go through the
// Server Actions in ./actions.ts, which check again, write in one
// transaction with the version check, and refresh this page.

export async function generateMetadata({ params }: PageProps<"/admin/parcels/[id]/edit">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Edit parcel ${id}` };
}

const MINISTRY_CHOICES: readonly Choice[] = MINISTRIES.map((m) => ({ value: m.code, label: `${m.code} — ${m.nameEn}` }));
const UTILISATION_CHOICES: readonly Choice[] = UTILISATIONS.map((u) => ({ value: u, label: UTILISATION_LABELS[u] }));

function historyRow(change: ParcelChange): HistoryRow {
  const when = formatTimestamp(change.changedAt, true);
  return {
    id: change.id,
    label: CHANGE_EVENT_LABELS[change.event],
    summary: change.summary,
    meta: change.changedBy === null ? `Changed ${when}, editor not recorded` : `Changed by ${change.changedBy}, ${when}`,
  };
}

export default async function EditParcelPage({ params }: PageProps<"/admin/parcels/[id]/edit">) {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  const { id } = await params;
  // Reads the database per request, in one snapshot.
  const data = await getParcelForEdit(id);
  if (!data) notFound();
  const { parcel, version, original } = data;
  const estimated = parcel.estimateOf !== undefined;

  const revertUnavailable =
    original === null
      ? "This parcel has no original version to go back to."
      : sameFacts(parcel, original)
        ? "This parcel's facts match its original version, so there is nothing to revert."
        : null;

  const lastChange =
    data.updatedAt === null
      ? "Not changed since the data was seeded."
      : `Last changed ${data.updatedBy === null ? "" : `by ${data.updatedBy}, `}${formatTimestamp(data.updatedAt, true)}${data.updatedBy === null ? ", editor not recorded" : ""}.`;

  return (
    <Main>
      <PageHeader
        breadcrumb={[
          { label: "Portfolio" },
          { label: "Land register", href: "/land" },
          { label: parcel.id, href: `/assessment/${parcel.id}` },
          { label: "Edit" },
        ]}
        title={`Edit parcel · ${parcel.id}`}
        badge={estimated ? <EstimatePill /> : undefined}
        intro="Correct this parcel's facts. Every change is kept in its history with who made it, the latest change can be undone, and the parcel can go back to its original version."
        meta={
          <>
            Version <span data-testid="parcel-version">{version}</span> · {lastChange}
          </>
        }
        action={
          <ButtonLink href={`/assessment/${parcel.id}`} variant="secondary">
            Back to decision matrix
          </ButtonLink>
        }
      />
      <Callout tone="advisory" title="Synthetic or invented values only">
        Until the owner decides how real data may be held (decision D26), never enter real land records, title details, valuations or
        coordinates here. Everyone signed in sees a saved change straight away.
      </Callout>
      <ParcelEditor
        parcelId={parcel.id}
        state={parcel.state}
        version={version}
        estimated={estimated}
        form={factsToForm(parcel)}
        ministries={MINISTRY_CHOICES}
        utilisations={UTILISATION_CHOICES}
        revertUnavailable={revertUnavailable}
        history={data.history.map(historyRow)}
        moreHistory={data.moreHistory}
      />
    </Main>
  );
}
