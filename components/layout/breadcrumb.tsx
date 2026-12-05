import Link from "next/link";
import { Fragment } from "react";

/** One step of a breadcrumb. A step without `href` is a group name or the page itself. */
export interface Crumb {
  label: string;
  href?: string;
}

/**
 * Where the page sits (ticket 27): its navigation group, or the pages above it,
 * then the page itself, which is marked as the current page.
 */
export function Breadcrumb({ items }: { items: readonly Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-muted">
      <ol className="flex flex-wrap items-center gap-x-1.5">
        {items.map((it, i) => {
          const last = i === items.length - 1;
          return (
            <Fragment key={`${i}-${it.label}`}>
              {i > 0 && (
                <li aria-hidden="true" className="text-muted">
                  ›
                </li>
              )}
              <li>
                {it.href && !last ? (
                  <Link href={it.href}>{it.label}</Link>
                ) : (
                  <span aria-current={last ? "page" : undefined}>{it.label}</span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
