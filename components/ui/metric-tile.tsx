import type { ReactNode } from "react";

/**
 * One key figure: a label, the figure, a note that gives its basis, and any
 * further lines as `children` (ticket 26, D22). Extra `data-*` props, such as
 * `data-testid`, go on the tile.
 */
export function MetricTile({
  label,
  value,
  note,
  children,
  className = "",
  ...data
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
  className?: string;
  [data: `data-${string}`]: string;
}) {
  return (
    <div className={`flex flex-col gap-1.5 rounded-card border border-line bg-white p-[18px] shadow-card ${className}`} {...data}>
      <span className="text-[13px] font-semibold text-muted">{label}</span>
      <span className="text-2xl font-bold tracking-tight text-navy tabular-nums sm:whitespace-nowrap">{value}</span>
      {note !== undefined && <span className="text-[13px] text-body">{note}</span>}
      {children}
    </div>
  );
}
