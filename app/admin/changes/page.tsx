import type { Metadata } from "next";
import { connection } from "next/server";
import { ChangesFilterForm, ChangesList, ChangesPager } from "@/components/admin/recent-changes";
import { Main, PageHeader } from "@/components/layout";
import { ButtonLink, Callout, EmptyState } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getChangeEditors, getRecentChanges } from "@/lib/db/recent-changes";
import {
  CHANGES_PATH,
  changesFilterHref,
  hasFilters,
  IGNORED_FILTER_LABELS,
  pageCount,
  parseChangesFilters,
  showingLabel,
} from "@/lib/recent-changes";

export const metadata: Metadata = { title: "Recent changes" };

// Recent changes (ticket 41; ARCHITECTURE.md §10.7, D27): every change made
// in the app, newest first, from the parcel, figure and wording log and the
// action tracker's log, 50 to a page, with filters kept in the URL (D3).
// Administrators only: anyone else gets the not-found page (requireAdmin()).
// It only reads; undo stays on each parcel's and content item's own page.

export default async function RecentChangesPage({ searchParams }: PageProps<"/admin/changes">) {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const { filters, ignored } = parseChangesFilters(await searchParams);
  const [{ entries, total }, editors] = await Promise.all([getRecentChanges(filters), getChangeEditors()]);
  const pages = pageCount(total);
  const showing = showingLabel(filters.page, entries.length, total);
  const filtered = hasFilters(filters);

  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Administration" }, { label: "Recent changes" }]}
        title="Recent changes"
        intro="Every change made in the app, newest first: parcels, the learning figures, the wording and the action tracker. Open an entry to see it, and undo it there if it is still the latest change. Account changes are not listed. This is a change log for the demonstration, not an official record."
      />
      {ignored.length > 0 && (
        <Callout tone="advisory" title="Some filters in the address were ignored">
          <span data-testid="ignored-filters">
            Not understood, so not applied: {ignored.map((f) => IGNORED_FILTER_LABELS[f]).join(", ")}. The list below uses the other
            filters.
          </span>
        </Callout>
      )}
      {/* Keyed by the filters, so its fields show the new ones after a link changes them without a full page load. */}
      <ChangesFilterForm key={changesFilterHref(filters)} filters={filters} editors={editors} />
      <section aria-labelledby="changes-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="changes-heading" className="text-h3 font-semibold text-navy">
            Changes
            {pages > 1 && <span className="sr-only">, page {Math.min(filters.page, pages)} of {pages}</span>}
          </h2>
          {total > 0 && (
            <p className="text-[15px] text-body" data-testid="changes-count">
              {`${total} ${total === 1 ? "change" : "changes"}${filtered ? (total === 1 ? " matches these filters" : " match these filters") : " in all"}.${showing ? ` ${showing}.` : ""}`}
            </p>
          )}
        </div>
        {entries.length > 0 ? (
          <ChangesList entries={entries} caption={`${showing ?? ""}, newest first`} />
        ) : total > 0 ? (
          <EmptyState
            id="changes-empty"
            title={`Page ${filters.page} has no changes`}
            action={<ButtonLink href={changesFilterHref(filters, { page: 1 })}>Go to the first page</ButtonLink>}
          >
            There are {pages} {pages === 1 ? "page" : "pages"} of changes with these filters.
          </EmptyState>
        ) : filtered ? (
          <EmptyState id="changes-empty" title="No change matches" action={<ButtonLink href={CHANGES_PATH}>Clear filters</ButtonLink>}>
            Try a wider date range, another kind or everyone.
          </EmptyState>
        ) : (
          <EmptyState id="changes-empty" title="No changes yet">
            Changes made in the app to parcels, the figures, the wording and the action tracker will be listed here.
          </EmptyState>
        )}
        <ChangesPager filters={filters} pages={pages} />
      </section>
    </Main>
  );
}
