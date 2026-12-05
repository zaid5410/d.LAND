"use client";

import Form from "next/form";
import type { Ref } from "react";
import { SEARCH_MAX } from "@/lib/filters";

// "Find a parcel" (ticket 27, D23; board "Component · Banner and top bar").
// A GET form to /find, which goes to the parcel's assessment when one parcel
// matches, or to the land register filtered by the text otherwise (lib/find.ts).
// It works without JavaScript; with it, next/form navigates on the client.
// Enter sends it, as in the design.
//
// - "dark": in the top bar from 960 px, on navy, with the label read by screen readers only.
// - "light": first in the menu drawer below 960 px, with a visible label.

export const FIND_LABEL = "Find a parcel";

function SearchIcon({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className={className}
    >
      <path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4" />
    </svg>
  );
}

export function ParcelSearch({
  id,
  tone,
  className = "",
  ref,
  onSubmit,
}: {
  id: string;
  tone: "dark" | "light";
  className?: string;
  /** The drawer focuses the input when it opens. */
  ref?: Ref<HTMLInputElement>;
  /** Called as the search is sent; the drawer closes itself. */
  onSubmit?: () => void;
}) {
  const dark = tone === "dark";
  return (
    <Form
      action="/find"
      prefetch={false}
      role="search"
      aria-label={FIND_LABEL}
      className={className}
      onSubmit={(event) => {
        // Empty the field once the search is on its way, so it is ready for the next one.
        const form = event.currentTarget;
        setTimeout(() => form.reset(), 0);
        onSubmit?.();
      }}
    >
      <label htmlFor={id} className={dark ? "sr-only" : "mb-1.5 block text-sm font-semibold text-ink"}>
        {FIND_LABEL}
      </label>
      <div className="relative">
        <SearchIcon
          className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${dark ? "text-on-dark-muted" : "text-muted"}`}
        />
        <input
          ref={ref}
          id={id}
          name="q"
          type="search"
          maxLength={SEARCH_MAX}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={dark ? "Find a parcel: ID, district, state or ministry" : "ID, district, state or ministry"}
          className={
            dark
              ? "min-h-10 w-full rounded-control border border-on-dark-muted bg-navy-field py-2 pl-9 pr-3 text-sm text-white placeholder:text-on-dark-muted"
              : "min-h-11 w-full rounded-control border border-field bg-white py-2.5 pl-9 pr-3 text-base text-ink placeholder:text-muted"
          }
        />
      </div>
    </Form>
  );
}
