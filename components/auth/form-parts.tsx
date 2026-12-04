import type { ReactNode } from "react";
import { inputCls } from "@/components/ui";

// Shared pieces of the sign-in and sign-up forms (ticket 21). Same field,
// error and button styles as the action tracker's editor.

export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-md border border-red-line bg-red-wash px-3 py-2.5 text-sm font-semibold text-red-ink">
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
        <p id={`${id}-hint`} className="text-[13px] text-subtle">
          {hint}
        </p>
      )}
      <input
        id={id}
        className={`${inputCls} ${error ? "border-red" : ""}`}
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
    <button
      type="submit"
      disabled={pending}
      className="min-h-11 rounded-lg bg-teal px-[18px] py-2.5 text-[15px] font-semibold text-white hover:bg-teal-hover disabled:cursor-not-allowed disabled:opacity-70"
    >
      {pending ? pendingText : children}
    </button>
  );
}
