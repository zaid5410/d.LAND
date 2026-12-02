import type { Metadata } from "next";
import { FilterBar } from "@/components/filter-bar";
import { ButtonLink, Card, Main, PageTitle, Stepper } from "@/components/ui";

export const metadata: Metadata = { title: "Land register: no results" };

const ACTIVE = ["Search: Kuching", "State: Johor", "Ministry: KKM", "Utilisation: Idle"];

export default function NoResultsPage() {
  return (
    <>
      <Stepper states={["done", "current", "todo", "todo", "todo", "todo"]} />
      <Main>
        <PageTitle
          title="Land register"
          intro="Search and filter synthetic parcels. Select a parcel to review its evidence, sources and verification status."
        />
        <FilterBar
          idPrefix="e"
          withSearch
          values={{ q: "Kuching", state: "Johor", ministry: "KKM", utilisation: "Idle" }}
          countText="0 of 12 parcels"
        />
        <ul aria-label="Active filters" className="flex flex-wrap gap-2 text-[13px]">
          {ACTIVE.map((f) => (
            <li key={f} className="rounded-full bg-teal-soft px-3 py-1.5 font-semibold text-teal-ink">{f}</li>
          ))}
        </ul>
        <Card aria-labelledby="empty-h" className="flex flex-col items-center gap-3.5 px-6 py-14 text-center">
          <svg aria-hidden="true" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#6b7686" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4.2-4.2" />
            <path d="M8 11h6" />
          </svg>
          <h2 id="empty-h" className="text-xl font-bold text-navy">No parcels match these filters</h2>
          <p className="max-w-[520px] text-[15px] text-muted">
            None of the 12 synthetic parcels match all four filters. Remove a filter or clear them all to see the full register.
          </p>
          <ButtonLink href="/land">Clear all filters</ButtonLink>
        </Card>
      </Main>
    </>
  );
}
