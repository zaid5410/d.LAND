import { useState } from "react";

/**
 * A control's own copy of a value held in the URL (D3; ticket 31). A control
 * that writes the URL with `router.replace` shows its new value at once,
 * instead of snapping back until the URL catches up, and follows the URL when
 * it changes from elsewhere (the back button, "clear filters").
 *
 * The URL lags behind the control, so while someone types it can arrive at
 * values the control wrote earlier ("w.p." while the box already reads
 * "w.p. kua"). The hook remembers each value it wrote, as the URL will hold it
 * (`toUrl`: for a search box, trimmed), and leaves the control alone when the
 * URL arrives at one of them; any other URL value replaces the control's.
 * Compares with `Object.is`, so give it strings, booleans or other plain
 * values. Import it from this file, not `components/ui`, whose index server
 * components import.
 */
export function useUrlCopy<T>(urlValue: T, toUrl: (value: T) => T = (value) => value): [T, (value: T) => void] {
  const [value, setValue] = useState(urlValue);
  const [seen, setSeen] = useState(urlValue);
  // Values written to the URL that it has not reached yet, oldest first.
  const [pending, setPending] = useState<readonly T[]>([]);

  if (!Object.is(seen, urlValue)) {
    setSeen(urlValue);
    const ours = pending.findIndex((p) => Object.is(p, urlValue));
    if (ours >= 0) {
      // One of this control's own writes arriving: keep what it shows now.
      setPending(pending.slice(ours + 1));
    } else {
      setPending([]);
      setValue(urlValue);
    }
  }

  const write = (next: T) => {
    setValue(next);
    const inUrl = toUrl(next);
    // A write that leaves the URL as the last one left it (a trailing space)
    // never arrives, so it is not waited for.
    setPending((list) => (Object.is(inUrl, list.at(-1) ?? seen) ? list : [...list, inUrl]));
  };
  return [value, write];
}
