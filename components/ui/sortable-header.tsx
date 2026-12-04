import Link from "next/link";
import type { ReactNode } from "react";

export type SortDirection = "ascending" | "descending" | "none";

/** How the header sorts: through the URL, or in place. Exactly one is given. */
type SortTarget = { href: string; onSort?: never } | { onSort: () => void; href?: never };

/**
 * A table column header that sorts the table (ticket 26, D22). The sorted
 * column carries `aria-sort`; the arrow is drawn for sighted users and the
 * button says what activating it does. Give `href` to sort through the URL, or
 * `onSort` to sort in place.
 */
export function SortableHeader({
  label,
  direction,
  href,
  onSort,
  align = "left",
  className = "",
}: {
  label: string;
  direction: SortDirection;
  align?: "left" | "right";
  className?: string;
} & SortTarget) {
  const next = direction === "ascending" ? "descending" : "ascending";
  const arrow = direction === "ascending" ? "↑" : direction === "descending" ? "↓" : "↕";
  const content: ReactNode = (
    <>
      {label}
      <span aria-hidden="true" className={direction === "none" ? "text-muted" : "text-teal"}>
        {arrow}
      </span>
      <span className="sr-only">, sort {next}</span>
    </>
  );
  const cls = `inline-flex min-h-11 items-center gap-1 font-semibold text-body no-underline hover:text-navy ${
    align === "right" ? "flex-row-reverse" : ""
  }`;
  return (
    <th
      scope="col"
      aria-sort={direction === "none" ? undefined : direction}
      className={`px-3 py-1 ${align === "right" ? "text-right" : "text-left"} ${className}`}
    >
      {href !== undefined ? (
        <Link href={href} scroll={false} className={cls}>
          {content}
        </Link>
      ) : (
        <button type="button" onClick={onSort} className={cls}>
          {content}
        </button>
      )}
    </th>
  );
}
