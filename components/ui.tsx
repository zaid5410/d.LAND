import Link from "next/link";
import type { ReactNode } from "react";

export type Tone = "pass" | "fail" | "warn" | "info" | "neutral" | "navy" | "navySoft" | "amber" | "idle";

const TONES: Record<Tone, string> = {
  pass: "bg-teal-soft text-teal-ink",
  fail: "bg-red-soft text-red-ink",
  warn: "bg-warn-soft text-warn-ink",
  info: "bg-info-soft text-info-ink",
  neutral: "bg-grey-soft text-body",
  navy: "bg-navy text-white",
  navySoft: "bg-navy-soft text-navy",
  amber: "bg-amber-soft text-amber-ink",
  idle: "bg-idle-soft text-idle-ink",
};

export function Pill({ tone, children, className = "" }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-[3px] text-xs font-bold ${TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}

export type StepState = "done" | "current" | "todo" | "hold";
const STEPS = ["Identify", "Validate", "Assess", "Recommend", "Authorise", "Monitor"] as const;

export function Stepper({ states, holdLabel }: { states: StepState[]; holdLabel?: string }) {
  return (
    <div className="border-b border-line bg-white">
      <ol aria-label="Decision process" className="mx-auto flex max-w-[1200px] flex-wrap gap-1 px-6 py-2.5 text-[13px]">
        {STEPS.map((name, i) => {
          const s = states[i] ?? "todo";
          const cls =
            s === "done"
              ? "bg-teal-soft text-teal-ink"
              : s === "current"
                ? "bg-navy font-semibold text-white"
                : s === "hold"
                  ? "bg-red-soft font-semibold text-red-ink"
                  : "bg-line-soft text-body";
          return (
            <li key={name} className={`rounded-full px-3 py-1.5 ${cls}`} aria-current={s === "current" ? "step" : undefined}>
              {i + 1} {name}
              {s === "done" ? " ✓" : ""}
              {s === "hold" && holdLabel ? `: ${holdLabel}` : ""}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function Main({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-6 pb-12 pt-8">{children}</main>;
}

export function PageTitle({ title, intro, action }: { title: string; intro: ReactNode; action?: ReactNode }) {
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

export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={`rounded-[10px] border border-line bg-white ${className}`} {...rest}>
      {children}
    </section>
  );
}

export function ButtonLink({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" | "light" }) {
  const cls =
    variant === "primary"
      ? "bg-teal text-white hover:bg-teal-hover hover:text-white"
      : variant === "light"
        ? "bg-white text-navy hover:bg-line-soft hover:text-navy"
        : "border border-navy bg-white text-navy hover:bg-line-soft hover:text-navy";
  return (
    <Link href={href} className={`inline-block rounded-lg px-[18px] py-3 text-center text-[15px] font-semibold no-underline ${cls}`}>
      {children}
    </Link>
  );
}

/** A horizontally scrollable, keyboard-focusable wrapper for wide tables. */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto">
      {children}
    </div>
  );
}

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

export function Breadcrumb({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-subtle">
      {items.map((it, i) => (
        <span key={it.label}>
          {i > 0 && " / "}
          {it.href ? <Link href={it.href}>{it.label}</Link> : <span aria-current="page">{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}
