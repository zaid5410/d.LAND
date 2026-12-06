import { useState } from "react";
import { initialCopy, urlArrived, wrote } from "@/lib/url-copy";

/**
 * A control's own copy of a value held in the URL (D3; ticket 31). A control
 * that writes the URL with `router.replace` shows its new value at once,
 * instead of snapping back until the URL catches up, and follows the URL when
 * it changes from elsewhere (the back button, "clear filters"). The URL lags
 * behind, so it can arrive at a value the control wrote earlier ("w.p." while
 * the box already reads "w.p. kua"); those arrivals leave the control alone.
 * The rules are pure steps in `lib/url-copy.ts`. `toUrl` gives a value as the
 * URL will hold it (for a search box, trimmed). Compares with `Object.is`, so
 * give it strings, booleans or other plain values. Import it from this file,
 * not `components/ui`, whose index server components import.
 */
export function useUrlCopy<T>(urlValue: T, toUrl: (value: T) => T = (value) => value): [T, (value: T) => void] {
  const [copy, setCopy] = useState(() => initialCopy(urlValue));
  const next = urlArrived(copy, urlValue);
  // Adjusting state while rendering, when the URL has changed (React's
  // pattern for state derived from a changing prop).
  if (next !== copy) setCopy(next);
  return [next.value, (value: T) => setCopy((current) => wrote(current, value, toUrl(value)))];
}
