import type { ReactNode } from "react";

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

export const inputCls =
  "min-h-11 rounded-md border border-field bg-white px-3 py-2.5 text-[15px] text-ink";
