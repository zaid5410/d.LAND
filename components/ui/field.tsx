import type { ComponentProps, ReactNode } from "react";

/** A label above a control. The label's `htmlFor` is `id`, so give the control the same `id`. */
export function Field({ id, label, children, className = "" }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-[13px] font-semibold text-body">
        {label}
      </label>
      {children}
    </div>
  );
}

/**
 * The classes for a text input or select: 44 px tall, with the `field` border
 * that meets 3:1 (D22). `active` marks a control whose filter is applied;
 * `invalid` one whose value has an error.
 */
export function inputClass({ active = false, invalid = false }: { active?: boolean; invalid?: boolean } = {}): string {
  const border = invalid ? "border-red" : active ? "border-teal" : "border-field";
  return `min-h-11 rounded-control border bg-white px-3 py-2.5 text-[15px] text-ink ${border}`;
}

type SelectProps = {
  id: string;
  label: string;
  /** Marks the select as applied, as a filter, with a teal border. */
  active?: boolean;
  className?: string;
} & Omit<ComponentProps<"select">, "id" | "className">;

/** A labelled drop-down. */
export function Select({ id, label, active, className, children, ...rest }: SelectProps) {
  return (
    <Field id={id} label={label} className={className}>
      <select id={id} className={inputClass({ active })} {...rest}>
        {children}
      </select>
    </Field>
  );
}

type SearchFieldProps = {
  id: string;
  label: string;
  active?: boolean;
  className?: string;
} & Omit<ComponentProps<"input">, "id" | "className" | "type">;

/** A labelled search box, with a magnifier drawn inside it. */
export function SearchField({ id, label, active, className, ...rest }: SearchFieldProps) {
  return (
    <Field id={id} label={label} className={className}>
      <div className="relative">
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4.2-4.2" />
        </svg>
        <input id={id} type="search" className={`${inputClass({ active })} w-full pl-10`} {...rest} />
      </div>
    </Field>
  );
}
