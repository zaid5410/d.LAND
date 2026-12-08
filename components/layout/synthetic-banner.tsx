import { SITE_TEXT } from "@/lib/config/site-text";

/** The banner's first sentence. Fixed in code: it cannot be edited in the app (ticket 40, D28). */
export const BANNER_TEXT = "Synthetic demonstration data — not for official decisions.";
/**
 * The default second sentence (tickets 33, 34 and 36; D24, D25): the
 * idle-land figures and the estimated lots built from them are for learning
 * only. From ticket 40 administrators may change it (`banner.learning`),
 * through the wording checks, which keep it saying so.
 */
export const BANNER_LEARNING_NOTE = SITE_TEXT["banner.learning"].defaultValue;

/**
 * The synthetic-data banner (ARCHITECTURE.md §11). Rendered once in the root
 * layout, so it appears on every page, including error and not-found pages.
 * It cannot be dismissed. Its second sentence covers the Kuala Lumpur and PTP idle-land figures and the
 * estimated lots built from them (tickets 33, 34 and 36); the layout passes the stored one (ticket 40),
 * rendered as plain text.
 */
export function SyntheticBanner({ learningNote = BANNER_LEARNING_NOTE }: { learningNote?: string }) {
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
      <span data-testid="banner-learning">{learningNote}</span>
    </div>
  );
}
