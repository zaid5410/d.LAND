import Form from "next/form";
import { SEARCH_MAX } from "@/lib/filters";

// "Find a parcel" (ticket 27, D23). Sends the text to /find, which goes to the
// parcel's assessment when one parcel matches, or to the land register
// filtered by the state or the text otherwise (lib/find-parcel.ts). A plain GET
// form, so it works before the page's JavaScript has loaded.

/** The placeholders: the top bar's as on the TopBar artboard, the drawer's naming every field searched. */
export const FIND_PLACEHOLDER = { dark: "Find a parcel: ID, district or ministry", light: "ID, district, state or ministry" } as const;

export function FindParcelForm({ id, tone }: { id: string; tone: "dark" | "light" }) {
  const dark = tone === "dark";
  return (
    <Form
      action="/find"
      prefetch={false}
      role="search"
      aria-label="Find a parcel"
      className={dark ? "min-w-0 flex-[0_1_340px]" : "flex flex-col gap-1.5"}
    >
      <label htmlFor={id} className={dark ? "sr-only" : "text-sm font-semibold text-ink"}>
        Find a parcel
      </label>
      <div className="relative">
        {/* The input is the box, so its own focus ring goes round the whole field. On navy its
            border is on-dark-muted: navy-600 is only 1.44:1 there, below the 3:1 a field
            boundary needs (WCAG 1.4.11). */}
        <input
          id={id}
          name="q"
          type="search"
          autoComplete="off"
          maxLength={SEARCH_MAX}
          placeholder={FIND_PLACEHOLDER[tone]}
          className={`w-full rounded-control border py-2 pl-3 pr-11 ${
            dark
              ? "min-h-10 border-on-dark-muted bg-navy-700 text-sm text-white placeholder:text-on-dark-muted"
              : "min-h-11 border-field bg-white text-base text-ink placeholder:text-muted"
          }`}
        />
        <button
          type="submit"
          aria-label="Find"
          className={`absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-control ${
            dark ? "text-on-dark-muted hover:text-white" : "text-muted hover:text-ink"
          }`}
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4.2-4.2" />
          </svg>
        </button>
      </div>
    </Form>
  );
}
