import type { ReactNode } from "react";

/** The page's single `<h1>`, an introduction, and an optional action beside it. */
export function PageHeader({ title, intro, action }: { title: ReactNode; intro: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-3xl font-bold leading-tight tracking-tight text-navy">{title}</h1>
        <p className="text-[15px] text-muted">{intro}</p>
      </div>
      {action}
    </div>
  );
}
