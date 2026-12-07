import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ParcelList, type ParcelListRow } from "@/components/admin/parcel-list";
import { Main, PageHeader } from "@/components/layout";
import { ButtonLink, Callout, Card } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getParcelList, type ParcelListItem } from "@/lib/db/parcel-edits";
import { formatHectares, formatTimestamp } from "@/lib/format";

export const metadata: Metadata = { title: "Parcels" };

// The parcel list (ticket 39; ARCHITECTURE.md §10.7, D27): every active
// parcel with a link to its edit page, or (`?show=archived`) every archived
// one with Restore, and Add parcel. Administrators only: a signed-in non-admin
// gets the not-found page (requireAdmin()). After an archive the edit page
// opens the Archived view with `&archived=<id>`, which says so.

type Show = "active" | "archived";

function showFrom(value: string | string[] | undefined): Show {
  return value === "archived" ? "archived" : "active";
}

function kind(item: ParcelListItem): string | null {
  if (item.estimated) return "Estimated lot";
  if (item.addedInApp) return "Added in the app";
  return null;
}

function toRow(item: ParcelListItem): ParcelListRow {
  const when = formatTimestamp(item.changedAt, true);
  return {
    id: item.id,
    state: item.state,
    ministry: item.ministry,
    district: item.district,
    area: formatHectares(item.areaHa, 2),
    kind: kind(item),
    version: item.version,
    changed: item.changedAt === null ? "Not changed since the data was seeded" : `${item.changedBy ?? "Editor not recorded"}, ${when}`,
  };
}

function ViewLinks({ show }: { show: Show }) {
  const views: readonly { value: Show; label: string; href: string }[] = [
    { value: "active", label: "Active", href: "/admin/parcels" },
    { value: "archived", label: "Archived", href: "/admin/parcels?show=archived" },
  ];
  return (
    <nav aria-label="Which parcels to list" data-testid="parcel-views">
      <ul className="flex flex-wrap gap-1 border-b border-line">
        {views.map((v) => {
          const current = v.value === show;
          return (
            <li key={v.value}>
              <Link
                href={v.href}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center border-b-[3px] px-4 text-[15px] font-semibold no-underline ${
                  current ? "border-teal text-navy" : "border-transparent text-body hover:border-line hover:text-navy"
                }`}
              >
                {v.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export default async function AdminParcelsPage({ searchParams }: PageProps<"/admin/parcels">) {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const query = await searchParams;
  const show = showFrom(query.show);
  const items = await getParcelList(show);
  const justArchived = show === "archived" && typeof query.archived === "string" ? items.find((i) => i.id === query.archived) : undefined;

  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Administration" }, { label: "Parcels" }]}
        title="Parcels"
        intro="Add a synthetic parcel, open a parcel to edit or archive it, and restore an archived one. An archived parcel is hidden from every screen, total, count and the map, but nothing is deleted."
        action={<ButtonLink href="/admin/parcels/new">Add parcel</ButtonLink>}
      />
      {justArchived && (
        <Callout tone="info" title={`Parcel ${justArchived.id} archived`}>
          <span data-testid="archived-notice">It is hidden everywhere. Restore it below if that was a mistake.</span>
        </Callout>
      )}
      <ViewLinks show={show} />
      <Card aria-label={show === "archived" ? "Archived parcels" : "Active parcels"} className="overflow-hidden">
        <ParcelList rows={items.map(toRow)} archived={show === "archived"} />
      </Card>
    </Main>
  );
}
