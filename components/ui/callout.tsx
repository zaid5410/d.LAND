import type { ReactNode } from "react";

/**
 * A boxed message (ticket 26, D22). `advisory` is the amber "indicative,
 * suggested for review" note from the canvas; `info` a neutral blue note;
 * `neutral` a grey one; `danger` a red warning, such as a blocked parcel.
 */
export type CalloutTone = "advisory" | "info" | "neutral" | "danger";

const TONES: Readonly<Record<CalloutTone, string>> = {
  advisory: "border border-callout-line bg-callout-soft text-amber-ink",
  info: "bg-info-soft text-info-ink",
  neutral: "border border-line bg-grey-soft text-body",
  danger: "border border-red-line bg-red-soft text-red-ink",
};

export function Callout({
  tone = "advisory",
  title,
  children,
  className = "",
  role = "note",
}: {
  tone?: CalloutTone;
  title?: ReactNode;
  children: ReactNode;
  className?: string;
  /** `note` by default; pass `null` when the callout is not a side note, such as the main message of a page. */
  role?: "note" | "alert" | null;
}) {
  return (
    <div role={role ?? undefined} className={`rounded-card px-4 py-3 text-sm ${TONES[tone]} ${className}`}>
      {title !== undefined && <strong className="block">{title}</strong>}
      {children}
    </div>
  );
}
