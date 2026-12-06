import Link from "next/link";
import type { ReactNode } from "react";

export type SortDirection = "ascending" | "descending" | "none";

/**
 * How the header sorts: through the URL, or in place. Exactly one is given.
 * `replace` makes the link replace the history entry, as filters do (ticket 30).
 */
type SortTarget = { href: string; replace?: boolean; onSort?: never } | { onSort: () => void; href?: never; replace?: never };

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
  replace,
  onSort,
  nextDirection,
  align = "left",
  className = "",
}: {
  label: string;
  direction: SortDirection;
  /**
   * The direction activating the header sorts in, for the screen-reader hint.
   * By default the sorted column turns round and an unsorted one sorts
   * ascending; give it when a column starts otherwise (ticket 30: area starts
   * largest first).
   */
  nextDirection?: Exclude<SortDirection, "none">;
  align?: "left" | "right";
  className?: string;
} & SortTarget) {
  const next = nextDirection ?? (direction === "ascending" ? "descending" : "ascending");
  const arrow = direction === "ascending" ? "↑" : direction === "descending" ? "↓" : "↕";
  const content: ReactNode = (
    <>
      <span className={align === "right" ? "text-right" : "text-left"}>{label}</span>
      <span aria-hidden="true" className={`shrink-0 ${direction === "none" ? "text-muted" : "text-teal"}`}>
        {arrow}
      </span>
      <span className="sr-only">, sort {next}</span>
    </>
  );
  // A long label wraps rather than widening its column (ticket 32: the
  // register's "Suggested pathway" header, as on the artboard); the arrow
  // stays beside it.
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
        <Link href={href} replace={replace} scroll={false} className={cls}>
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
