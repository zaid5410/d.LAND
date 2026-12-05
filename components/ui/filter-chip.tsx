import type { ComponentProps, ReactNode } from "react";

/** The classes for a filter chip; `selected` chips are teal. */
export function chipClass(selected: boolean): string {
  return `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold ${
    selected ? "border-teal bg-teal-wash text-teal-ink" : "border-field bg-white text-body hover:bg-line-soft"
  }`;
}

type FilterChipProps = {
  label: ReactNode;
  /** How many parcels the filter would show, if known. */
  count?: number;
  selected: boolean;
} & Omit<ComponentProps<"button">, "children" | "type">;

/**
 * A toggle chip for a filter, with an optional count (ticket 26, D22).
 * `aria-pressed` tells screen readers whether it is applied; a tick shows it
 * to everyone else, so colour is not the only cue.
 */
export function FilterChip({ label, count, selected, className = "", ...rest }: FilterChipProps) {
  return (
    <button type="button" aria-pressed={selected} className={`${chipClass(selected)} ${className}`} {...rest}>
      {selected && <span aria-hidden="true">✓</span>}
      {label}
      {count !== undefined && <span className="font-normal">({count})</span>}
    </button>
  );
}
