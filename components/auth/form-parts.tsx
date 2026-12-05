import type { ReactNode } from "react";
import { Button, inputClass } from "@/components/ui";

// Shared pieces of the sign-in and sign-up forms (ticket 21). Same field,
// error and button styles as the action tracker's editor.

export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-control border border-red-line bg-red-wash px-3 py-2.5 text-sm font-semibold text-red-ink">
      {children}
    </p>
  );
}

export function TextField({
  id,
  label,
  error,
  hint,
  ...input
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "id">) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-body">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-[13px] text-muted">
          {hint}
        </p>
      )}
      <input
        id={id}
        className={inputClass({ invalid: Boolean(error) })}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...input}
      />
      {error && (
        <p id={`${id}-error`} className="text-[13px] font-semibold text-red-ink">
          {error}
        </p>
      )}
    </div>
  );
}

export function SubmitButton({ pending, children, pendingText }: { pending: boolean; children: ReactNode; pendingText: string }) {
  return (
    <Button type="submit" disabled={pending}>
      {pending ? pendingText : children}
    </Button>
  );
}
