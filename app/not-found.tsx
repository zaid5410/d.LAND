import type { Metadata } from "next";
import { Main, PageHeader } from "@/components/layout";
import { ButtonLink } from "@/components/ui";

export const metadata: Metadata = { title: "Page not found" };

// Shown for unknown routes and for unknown parcel IDs, which pages report with
// notFound() (ARCHITECTURE.md §10.1).
export default function NotFound() {
  return (
    <Main>
      <div className="flex flex-col items-start gap-3">
        <PageHeader
          title="Page not found"
          intro="There is no page at this address. If you followed a link to a parcel, its ID is not in the demonstration data."
        />
        <ButtonLink href="/land">Go to the land register</ButtonLink>
      </div>
    </Main>
  );
}
