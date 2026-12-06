import type { ReactNode } from "react";
import { Breadcrumb, type Crumb } from "./breadcrumb";

/**
 * The header every page starts with (ticket 27, D23; the Navigation artboard):
 * a breadcrumb, the page's single `<h1>`, a one-line purpose, and at most one
 * primary action beside them. `meta` is an optional second, smaller line, such
 * as the scoring configuration version. `badge` sits beside the `<h1>`, outside
 * it, so it never becomes part of the page's name (ticket 31: "Administrators
 * only").
 */
export function PageHeader({
  breadcrumb,
  title,
  intro,
  meta,
  action,
  badge,
}: {
  breadcrumb?: readonly Crumb[];
  title: ReactNode;
  intro: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      {breadcrumb && breadcrumb.length > 0 && <Breadcrumb items={breadcrumb} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* The heading's column gives way (its purpose line wraps) before the
            action drops below it (ticket 32). */}
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1.5">
          {badge ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="text-display font-bold tracking-tight text-navy">{title}</h1>
              {badge}
            </div>
          ) : (
            <h1 className="text-display font-bold tracking-tight text-navy">{title}</h1>
          )}
          <p className="text-[15px] text-body">{intro}</p>
          {meta && <p className="text-[13px] text-muted">{meta}</p>}
        </div>
        {action}
      </div>
    </div>
  );
}
