import type { Metadata } from "next";
import { NewParcelForm } from "@/components/admin/new-parcel-form";
import type { Choice } from "@/components/admin/parcel-editor";
import { Main, PageHeader } from "@/components/layout";
import { ButtonLink, Callout } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { STATES } from "@/lib/config/geography";
import { MINISTRIES } from "@/lib/config/ministries";
import { UTILISATION_LABELS } from "@/lib/overview";
import { UTILISATIONS } from "@/lib/validation";

export const metadata: Metadata = { title: "Add parcel" };

// Add a parcel (ticket 39; ARCHITECTURE.md §10.7, D27). Administrators only:
// a signed-in non-admin gets the not-found page (requireAdmin()). The form
// posts to the Server Action in ../actions.ts, which checks again and adds
// the parcel in one transaction. Nothing here reads the database.

const STATE_CHOICES: readonly Choice[] = STATES.map((s) => ({ value: s.name, label: s.name }));
const MINISTRY_CHOICES: readonly Choice[] = MINISTRIES.map((m) => ({ value: m.code, label: `${m.code} — ${m.nameEn}` }));
const UTILISATION_CHOICES: readonly Choice[] = UTILISATIONS.map((u) => ({ value: u, label: UTILISATION_LABELS[u] }));

export default async function NewParcelPage() {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Administration" }, { label: "Parcels", href: "/admin/parcels" }, { label: "Add" }]}
        title="Add parcel"
        intro="Add a synthetic parcel to the land register. Choose its state and record its facts; its options, checks, ratings and evidence come next, on its edit page."
        action={
          <ButtonLink href="/admin/parcels" variant="secondary">
            Back to parcels
          </ButtonLink>
        }
      />
      <Callout tone="advisory" title="Synthetic or invented values only">
        Until the owner decides how real data may be held (decision D26), never enter real land records, title details, valuations or
        coordinates here. Everyone signed in sees the new parcel straight away.
      </Callout>
      <NewParcelForm states={STATE_CHOICES} ministries={MINISTRY_CHOICES} utilisations={UTILISATION_CHOICES} />
    </Main>
  );
}
