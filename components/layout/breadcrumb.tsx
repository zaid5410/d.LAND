import Link from "next/link";

/** One step of a breadcrumb. A step without `href` is a group name or the current page. */
export interface Crumb {
  label: string;
  href?: string;
}

/**
 * The breadcrumb above a page's heading (ticket 27; the Navigation artboard),
 * such as "Portfolio › Land register › DL-SEL-001". The last step is the
 * current page.
 */
export function Breadcrumb({ items }: { items: readonly Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-muted">
      <ol className="flex flex-wrap items-center gap-x-1.5">
        {items.map((it, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${it.label}-${i}`} className="flex items-center gap-x-1.5">
              {i > 0 && <span aria-hidden="true">›</span>}
              {last ? (
                <span aria-current="page">{it.label}</span>
              ) : it.href ? (
                <Link href={it.href}>{it.label}</Link>
              ) : (
                <span>{it.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
