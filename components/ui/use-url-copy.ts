import { useState } from "react";

/**
 * A control's own copy of a value held in the URL (D3; ticket 31). A control
 * that writes the URL with `router.replace` shows its new value at once,
 * instead of snapping back until the URL catches up, and follows the URL when
 * it changes from elsewhere (the back button, "clear filters"). Compares with
 * `Object.is`, so give it strings, booleans or other plain values. Import it
 * from this file, not `components/ui`, whose index server components import.
 */
export function useUrlCopy<T>(urlValue: T): [T, (value: T) => void] {
  const [value, setValue] = useState(urlValue);
  const [seen, setSeen] = useState(urlValue);
  if (!Object.is(seen, urlValue)) {
    setSeen(urlValue);
    setValue(urlValue);
  }
  return [value, setValue];
}
