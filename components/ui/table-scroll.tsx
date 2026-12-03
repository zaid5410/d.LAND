import type { ReactNode } from "react";

/**
 * A horizontally scrollable, keyboard-focusable wrapper for wide tables.
 * `relative` makes it the containing block of absolutely positioned content
 * (such as `sr-only` text), so that content scrolls with the table instead of
 * widening the page.
 */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="relative overflow-x-auto">
      {children}
    </div>
  );
}
