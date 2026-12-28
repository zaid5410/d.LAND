import { GreenUsePill } from "@/components/green-use-pill";
import type { ColumnTone, ScenarioColumn } from "@/lib/scenarios";

export const HEAD_CLS: Readonly<Record<ColumnTone, string>> = {
  baseline: "bg-info-soft text-navy",
  suggested: "bg-teal-soft text-teal-ink",
  blocked: "bg-red-wash text-red-ink",
  other: "bg-canvas text-navy",
};

export const CELL_CLS: Readonly<Record<ColumnTone, string>> = {
  baseline: "",
  suggested: "bg-teal-wash font-medium",
  blocked: "bg-red-wash text-muted",
  other: "",
};

/** An option's column heading: how it is marked ("Baseline", "Restricted"), its name, then any green or interim use. */
export function OptionHeading({ column }: { column: ScenarioColumn }) {
  return (
    <th scope="col" className={`px-3.5 py-3 ${HEAD_CLS[column.tone]}`}>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-wider">{column.kicker}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[15px] font-bold">{column.name}</span>
          <GreenUsePill label={column.greenUse} />
        </span>
      </div>
    </th>
  );
}
