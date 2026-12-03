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

/** A rounded status label. Colour is never the only cue: it always carries text. */
export function Pill({ tone, children, className = "" }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-[3px] text-xs font-bold ${TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}
