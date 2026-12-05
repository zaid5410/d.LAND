import type { ReactNode } from "react";
import { Breadcrumb, type Crumb } from "./breadcrumb";

/**
 * The page header, the same on every page (ticket 27, D23; artboard
 * "3 · Navigation"): a breadcrumb, the page's single `<h1>`, a one-line
 * purpose, and at most one primary action beside them. `meta` is an optional
 * smaller line under the purpose, such as the scoring version.
 */
export function PageHeader({
  breadcrumb,
  title,
  intro,
  meta,
  action,
}: {
  breadcrumb?: readonly Crumb[];
  title: ReactNode;
  intro: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      {breadcrumb && <Breadcrumb items={breadcrumb} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-display font-bold tracking-tight text-navy">{title}</h1>
          <p className="text-[15px] text-body">{intro}</p>
          {meta && <p className="text-[13px] text-muted">{meta}</p>}
        </div>
        {action}
      </div>
    </div>
  );
}
