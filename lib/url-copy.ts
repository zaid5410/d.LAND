// A control's own copy of a value held in the URL (D3; ticket 31), as pure
// steps, so the edge cases are unit-tested (tests/url-copy.test.ts). The hook
// in components/ui/use-url-copy.ts holds one `UrlCopy` in React state.
//
// A control writes the URL with `router.replace`, which lags behind it: while
// someone types, the URL can arrive at a value the control wrote earlier, and
// a quick later write can supersede an earlier one, which then never arrives.

export interface UrlCopy<T> {
  /** What the control shows. */
  value: T;
  /** The URL value last seen. */
  seen: T;
  /** Values the control wrote, as the URL will hold them, that the URL has not reached; oldest first. */
  pending: readonly T[];
}

/** A copy that shows the URL's value. */
export function initialCopy<T>(urlValue: T): UrlCopy<T> {
  return { value: urlValue, seen: urlValue, pending: [] };
}

/**
 * The URL now holds `urlValue`. Unchanged: nothing to do. One of the control's
 * own writes: keep what the control shows, and forget that write and every
 * earlier one (an earlier write arriving after a later one is superseded, so
 * the newest matching write is taken). Anything else (the back button, "clear
 * filters", a link): show the URL's value and forget every write.
 */
export function urlArrived<T>(copy: UrlCopy<T>, urlValue: T): UrlCopy<T> {
  if (Object.is(copy.seen, urlValue)) return copy;
  const ours = findLastIndex(copy.pending, urlValue);
  if (ours >= 0) return { ...copy, seen: urlValue, pending: copy.pending.slice(ours + 1) };
  return { value: urlValue, seen: urlValue, pending: [] };
}

/**
 * The control wrote `next`, which the URL will hold as `inUrl`. A write that
 * leaves the URL as it is now supersedes every write still on its way, so
 * none is waited for; a write that repeats the last one waiting (a trailing
 * space) is not waited for twice.
 */
export function wrote<T>(copy: UrlCopy<T>, next: T, inUrl: T): UrlCopy<T> {
  if (Object.is(inUrl, copy.seen)) return { ...copy, value: next, pending: [] };
  if (Object.is(inUrl, copy.pending.at(-1))) return { ...copy, value: next };
  return { ...copy, value: next, pending: [...copy.pending, inUrl] };
}

function findLastIndex<T>(list: readonly T[], value: T): number {
  for (let i = list.length - 1; i >= 0; i--) if (Object.is(list[i], value)) return i;
  return -1;
}
