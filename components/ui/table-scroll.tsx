import type { ReactNode } from "react";

/** A horizontally scrollable, keyboard-focusable wrapper for wide tables. */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto">
      {children}
    </div>
  );
}
