"use client"; // Error boundaries must be Client Components.

import { Main } from "@/components/layout";
import { ButtonLink } from "@/components/ui";

// Shown when a page cannot load its data: the demonstration data failed its
// checks (ParcelDataError) or the database could not be reached
// (ARCHITECTURE.md §9.5). In production the browser receives only a generic
// message and a digest; the details are written to the server log, never to
// the page. The digest lets the server log entry be found.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    typeof error === "object" && error !== null && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  return (
    <Main>
      <title>Data unavailable · d.LAND</title>
      <div role="alert" className="flex flex-col items-start gap-3">
        <h1 className="text-3xl font-bold text-navy">The demonstration data could not be loaded</h1>
        <p className="text-[15px] text-muted">
          The demonstration data failed its checks or could not be loaded, so nothing is shown rather than figures
          that may be wrong. The details have been recorded in the server log.
        </p>
        {digest && <p className="text-[13px] text-subtle">Reference: {digest}</p>}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => retry()}
            className="min-h-11 rounded-lg bg-teal px-[18px] py-2.5 text-[15px] font-semibold text-white hover:bg-teal-hover"
          >
            Try again
          </button>
          <ButtonLink href="/method" variant="secondary">
            Read the method and limits
          </ButtonLink>
        </div>
      </div>
    </Main>
  );
}
