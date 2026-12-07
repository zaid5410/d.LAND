export const BANNER_TEXT = "Synthetic demonstration data — not for official decisions.";
/** Tickets 33, 34 and 36 (D24, D25): the idle-land figures and the estimated lots built from them are for learning only. */
export const BANNER_LEARNING_NOTE =
  "The idle-land figures and the 69 estimated lots built from them are for learning purposes only.";

/**
 * The synthetic-data banner (ARCHITECTURE.md §11). Rendered once in the root
 * layout, so it appears on every page, including error and not-found pages.
 * It cannot be dismissed. Its second sentence covers the Kuala Lumpur and PTP idle-land figures and the
 * estimated lots built from them (tickets 33, 34 and 36).
 */
export function SyntheticBanner() {
  return (
    <div
      role="note"
      aria-label="Data notice"
      className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 border-b border-amber-line bg-amber-soft px-6 py-2.5 text-center text-sm text-amber-ink"
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
      </svg>
      <strong>{BANNER_TEXT}</strong>
      <span>{BANNER_LEARNING_NOTE}</span>
    </div>
  );
}
