import type { ReactNode } from "react";

/**
 * Pill tones (ticket 26, D22). Status: pass, fail, unknown, neutral (not
 * applicable) and info ("suggested for review"). Observed utilisation: idle,
 * underutilised, utilised. `navy` is for the strongest emphasis, such as a high
 * score band.
 */
export type Tone = "pass" | "fail" | "unknown" | "neutral" | "info" | "navy" | "idle" | "underutilised" | "utilised";

const TONES: Readonly<Record<Tone, string>> = {
  pass: "bg-teal-soft text-teal-ink",
  fail: "bg-red-soft text-red-ink",
  unknown: "bg-amber-soft text-amber-ink",
  neutral: "bg-grey-soft text-body",
  info: "bg-info-soft text-info-ink",
  navy: "bg-navy text-white",
  idle: "bg-idle-soft text-idle-ink",
  underutilised: "bg-under-soft text-under-ink",
  utilised: "bg-teal-soft text-teal-ink",
};

/**
 * A rounded status label. Colour is never the only cue: `children` is the
 * status in words, and is required.
 */
export function Pill({ tone, children, className = "" }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-semibold ${TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}
