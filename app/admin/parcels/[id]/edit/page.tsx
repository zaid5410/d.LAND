import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ParcelEditor, type Choice, type EditTab, type HistoryRow } from "@/components/admin/parcel-editor";
import { Main, PageHeader } from "@/components/layout";
import { EstimatePill } from "@/components/register/estimate-pill";
import { ButtonLink, Callout } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { MINISTRIES } from "@/lib/config/ministries";
import { revertClearsCarbon } from "@/lib/carbon";
import { getParcelForEdit, type ParcelChange } from "@/lib/db/parcel-edits";
import { formatTimestamp } from "@/lib/format";
import { UTILISATION_LABELS } from "@/lib/overview";
import { canUndo, CHANGE_EVENT_LABELS, factsToForm, sameParcel } from "@/lib/parcel-edit";
import { UTILISATIONS } from "@/lib/validation";

// Edit a parcel: its facts (ticket 37), on a second tab its options, checks,
// ratings and evidence with an outcome preview (ticket 38; ARCHITECTURE.md
// §10.7, D27), and on a third its climate screening (ticket 45; §10.11, D31).
// The tab is in the URL (`?tab=options`), and the
// tabs are links, so they work by keyboard and can be bookmarked.
// Administrators only: a signed-in non-admin gets the not-found page
// (requireAdmin()), and so does an unknown parcel ID. Changes go through the
// Server Actions in ./actions.ts, which check again, write in one
// transaction with the version check, and refresh this page. An archived
// parcel's edit page is not found (ticket 39); it is restored from the
// Archived list. `?added=1` says the parcel was just added (ticket 39).

/** URL parameter for the open tab. */
const TAB_PARAM = "tab";

export async function generateMetadata({ params }: PageProps<"/admin/parcels/[id]/edit">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Edit parcel ${id}` };
}

const MINISTRY_CHOICES: readonly Choice[] = MINISTRIES.map((m) => ({ value: m.code, label: `${m.code} — ${m.nameEn}` }));
const UTILISATION_CHOICES: readonly Choice[] = UTILISATIONS.map((u) => ({ value: u, label: UTILISATION_LABELS[u] }));

/**
 * A history entry for the page. On an estimated lot, an entry that changed
 * its area came from a learning figure edit (ticket 40): it is undone on the
 * figure, under Administration → Content, so it has no Undo here.
 */
function historyRow(change: ParcelChange, estimated: boolean): HistoryRow {
  const when = formatTimestamp(change.changedAt, true);
  return {
    id: change.id,
    label: CHANGE_EVENT_LABELS[change.event],
    summary: change.summary,
    meta: change.changedBy === null ? `Changed ${when}, editor not recorded` : `Changed by ${change.changedBy}, ${when}`,
    undoable: canUndo(change.event) && !(estimated && change.areaChanged),
  };
}

/** The tab to open: `?tab=options`, `?tab=screening` or `?tab=facts`, else Facts, except an estimated lot opens on Options (its facts are fixed). */
function tabFrom(value: string | string[] | undefined, estimated: boolean): EditTab {
  if (value === "options" || value === "screening" || value === "facts") return value;
  return estimated ? "options" : "facts";
}

function TabLinks({ parcelId, tab }: { parcelId: string; tab: EditTab }) {
  const tabs: readonly { value: EditTab; label: string; href: string }[] = [
    { value: "facts", label: "Facts", href: `/admin/parcels/${parcelId}/edit?${TAB_PARAM}=facts` },
    { value: "options", label: "Options and evidence", href: `/admin/parcels/${parcelId}/edit?${TAB_PARAM}=options` },
    { value: "screening", label: "Climate screening", href: `/admin/parcels/${parcelId}/edit?${TAB_PARAM}=screening` },
  ];
  return (
    <nav aria-label="Parts of the parcel to edit" data-testid="edit-tabs">
      <ul className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map((t) => {
          const current = t.value === tab;
          return (
            <li key={t.value}>
              <Link
                href={t.href}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center border-b-[3px] px-4 text-[15px] font-semibold no-underline ${
                  current ? "border-teal text-navy" : "border-transparent text-body hover:border-line hover:text-navy"
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
        {/* Ticket 43: a land report updates the checks, citing the parcel's documents. */}
        <li className="ml-auto">
          <Link
            href={`/admin/parcels/${parcelId}/report`}
            className="inline-flex min-h-11 items-center px-4 text-[15px] font-semibold text-teal-ink underline"
            data-testid="land-report-link"
          >
            Land report
          </Link>
        </li>
      </ul>
    </nav>
  );
}

export default async function EditParcelPage({ params, searchParams }: PageProps<"/admin/parcels/[id]/edit">) {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  const { id } = await params;
  // Reads the database per request, in one snapshot.
  const data = await getParcelForEdit(id);
  if (!data) notFound();
  const { parcel, version, original } = data;
  const estimated = parcel.estimateOf !== undefined;
  const query = await searchParams;
  const tab = tabFrom(query[TAB_PARAM], estimated);
  const justAdded = query.added === "1" && data.addedInApp;

  const revertUnavailable =
    original === null
      ? data.addedInApp
        ? "This parcel was added in the app, so it has no original version to go back to. Archive it below if it is not wanted."
        : "This parcel has no original version to go back to."
      : // An estimated lot's area follows its figure (ticket 40), so revert leaves it as it is.
        sameParcel(parcel, estimated ? { ...original, areaHa: parcel.areaHa } : original)
        ? "This parcel matches its original version, so there is nothing to revert."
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
        intro="Correct this parcel's facts, options, checks, ratings, evidence and climate screening. Every change is kept in its history with who made it, the latest change can be undone, and the parcel can go back to its original version."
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
      {justAdded && (
        <Callout tone="info" title={`Parcel ${parcel.id} added`}>
          <span data-testid="added-notice">
            It has one Retain option with every Gate 1 check and rating unknown, and no evidence yet. Record them below, then check the
            outcome on its decision matrix.
          </span>
        </Callout>
      )}
      <TabLinks parcelId={parcel.id} tab={tab} />
      <ParcelEditor
        parcelId={parcel.id}
        tab={tab}
        parcel={parcel}
        state={parcel.state}
        version={version}
        estimated={estimated}
        form={factsToForm(parcel)}
        ministries={MINISTRY_CHOICES}
        utilisations={UTILISATION_CHOICES}
        revertUnavailable={revertUnavailable}
        // Production's originals were seeded before ticket 45, so they hold no screening.
        revertClearsScreening={original !== null && original.screening === undefined && parcel.screening !== undefined}
        revertClearsCarbon={revertClearsCarbon(original, parcel)}
        hasSavedAction={data.hasSavedAction}
        history={data.history.map((change) => historyRow(change, estimated))}
        moreHistory={data.moreHistory}
      />
    </Main>
  );
}
