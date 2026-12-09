import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandReportEditor } from "@/components/admin/land-report-form";
import { LandReportList } from "@/components/admin/land-report-list";
import { Main, PageHeader } from "@/components/layout";
import { EstimatePill } from "@/components/register/estimate-pill";
import { ButtonLink, Callout, Card } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getCitableDocuments, getLandReports } from "@/lib/db/land-reports";
import { getParcelForEdit } from "@/lib/db/parcel-edits";
import { malaysianToday } from "@/lib/land-report";

// The land report page (ticket 43; ARCHITECTURE.md §10.9, D29): the form that
// records a site inspection's findings on some of the six Gate 1 criteria,
// citing the parcel's documents, with an outcome preview; and the parcel's
// earlier reports, read-only. Administrators only: a signed-in non-admin gets
// the not-found page (requireAdmin()), and so does an unknown or archived
// parcel. A report goes through the Server Action in ./actions.ts, which
// checks again and writes it as one parcel change, undone from the parcel's
// history like any edit.

export async function generateMetadata({ params }: PageProps<"/admin/parcels/[id]/report">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Land report on ${id}` };
}

export default async function LandReportPage({ params }: PageProps<"/admin/parcels/[id]/report">) {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  const { id } = await params;
  // Reads the database per request.
  const data = await getParcelForEdit(id);
  if (!data) notFound();
  const { parcel, version } = data;
  const [citable, reports] = await Promise.all([getCitableDocuments(parcel.id), getLandReports(parcel.id)]);

  return (
    <Main>
      <PageHeader
        breadcrumb={[
          { label: "Portfolio" },
          { label: "Land register", href: "/land" },
          { label: parcel.id, href: `/assessment/${parcel.id}` },
          { label: "Edit", href: `/admin/parcels/${parcel.id}/edit` },
          { label: "Land report" },
        ]}
        title={`Land report · ${parcel.id}`}
        badge={parcel.estimateOf !== undefined ? <EstimatePill /> : undefined}
        intro="Record what a site inspection found on the Gate 1 criteria, citing the parcel's documents. The chosen options' checks are updated and the cited documents are added to the evidence. The report can be undone from the parcel's history."
        meta={
          <>
            Version <span data-testid="parcel-version">{version}</span>
          </>
        }
        action={
          <ButtonLink href={`/admin/parcels/${parcel.id}/edit`} variant="secondary">
            Back to edit parcel
          </ButtonLink>
        }
      />
      <Callout tone="advisory" title="Invented sample reports only">
        Until the owner decides how real data may be held (decision D26), every land report and every document it cites is an invented
        sample, not a real inspection or record. Everyone signed in sees the updated checks straight away.
      </Callout>
      <Card aria-labelledby="report-heading" className="flex flex-col gap-4 p-5">
        <h2 id="report-heading" className="text-h3 font-semibold text-navy">
          New land report
        </h2>
        <LandReportEditor parcel={parcel} version={version} citable={citable} today={malaysianToday()} />
      </Card>
      <Card aria-labelledby="earlier-reports-heading" className="flex flex-col gap-4 p-5">
        <h2 id="earlier-reports-heading" className="text-h3 font-semibold text-navy">
          Earlier reports
        </h2>
        <LandReportList reports={reports} parcel={parcel} />
      </Card>
    </Main>
  );
}
