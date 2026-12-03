"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { TableScroll } from "@/components/ui";
import { HIDE_PARAM, assessmentQuery } from "@/lib/assessment";
import { COST_BASIS, parseHiddenColumns, type ColumnTone, type ScenarioColumn } from "@/lib/scenarios";
import { BaselineDelta } from "./baseline-delta";
import { NonMonetisedImpacts } from "./non-monetised-impacts";

const HEAD_CLS: Readonly<Record<ColumnTone, string>> = {
  baseline: "bg-navy-soft text-navy",
  suggested: "bg-teal-soft text-teal-ink",
  blocked: "bg-[#f6f0ef] text-[#6e1414]",
  other: "bg-canvas text-navy",
};

const CELL_CLS: Readonly<Record<ColumnTone, string>> = {
  baseline: "",
  suggested: "bg-[#f7fcfb] font-medium",
  blocked: "bg-[#fbf8f8] text-[#5f6875]",
  other: "",
};

function List({ label, items }: { label: string; items: readonly string[] }) {
  if (items.length === 0) return <span className="text-subtle">None recorded</span>;
  return (
    <ul aria-label={label} className="flex list-disc flex-col gap-0.5 pl-4">
      {items.map((x, i) => (
        <li key={`${x}-${i}`}>{x}</li>
      ))}
    </ul>
  );
}

const ROWS: readonly { measure: string; cell: (c: ScenarioColumn) => ReactNode }[] = [
  { measure: "Gate 1", cell: (c) => c.gate1 },
  { measure: "Gate 2 score", cell: (c) => c.gate2 },
  { measure: "Change vs baseline", cell: (c) => <BaselineDelta delta={c.delta} /> },
  { measure: `One-off cost (${COST_BASIS})`, cell: (c) => c.capitalCost },
  { measure: `Annual net cost (${COST_BASIS})`, cell: (c) => c.annualNetCost },
  { measure: "Funding status", cell: (c) => c.funding },
  { measure: "Key risks", cell: (c) => <List label={`Key risks of ${c.name}`} items={c.risks} /> },
  {
    measure: "Non-monetised impacts",
    cell: (c) => <NonMonetisedImpacts optionName={c.name} impacts={c.nonMonetisedImpacts} />,
  },
];

interface Props {
  columns: readonly ScenarioColumn[];
  baselineId: string | null;
}

/**
 * The side-by-side comparison (ticket 17). Each option is a column, with the
 * retain baseline first. The column toggle writes hidden options to the URL
 * (`?hide=…`), so the view survives a reload and can be linked to; it must sit
 * inside a `<Suspense>` boundary. The baseline is always shown, and at least
 * one column always stays.
 */
export function ScenarioTable({ columns, baselineId }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const ids = useMemo(() => columns.map((c) => c.id), [columns]);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() =>
    parseHiddenColumns(searchParams.get(HIDE_PARAM), ids, baselineId),
  );
  const visible = columns.filter((c) => !hidden.has(c.id));

  function toggle(id: string, include: boolean) {
    const next = new Set(hidden);
    if (include) next.delete(id);
    else next.add(id);
    setHidden(next);
    const query = assessmentQuery(null, next, ids);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <>
      {columns.length > 1 && (
        <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-3 text-sm">
          <legend className="float-left mr-1 font-semibold text-body">Options shown</legend>
          {columns.map((c) => {
            const included = !hidden.has(c.id);
            const locked = c.id === baselineId || (included && visible.length === 1);
            return (
              <label key={c.id} className="flex min-h-6 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={included}
                  disabled={locked}
                  onChange={(e) => toggle(c.id, e.target.checked)}
                  className="h-5 w-5 flex-none accent-teal"
                />
                <span>
                  {c.name}
                  {c.id === baselineId && <span className="text-subtle"> (baseline, always shown)</span>}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <div className="sr-only" aria-live="polite">
        {visible.length} of {columns.length} options shown.
      </div>
      <TableScroll label="Scenario table, scrolls sideways on small screens">
        <table
          className="w-full table-fixed border-collapse text-sm"
          style={{ minWidth: `${180 + 190 * visible.length}px` }}
          aria-describedby="cmp-note"
        >
          <caption className="sr-only">Each option compared with the retain baseline</caption>
          <colgroup>
            <col style={{ width: "180px" }} />
          </colgroup>
          <thead>
            <tr className="text-left align-bottom">
              <th scope="col" className="bg-canvas px-5 py-3 font-semibold text-body">
                Measure
              </th>
              {visible.map((c) => (
                <th key={c.id} scope="col" className={`px-3.5 py-3 ${HEAD_CLS[c.tone]}`}>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider">{c.kicker}</span>
                    <span className="text-[15px] font-bold">{c.name}</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.measure} className="border-t border-line-soft align-top">
                <th scope="row" className="px-5 py-3 text-left font-semibold text-body">
                  {r.measure}
                </th>
                {visible.map((c) => (
                  <td key={c.id} className={`px-3.5 py-3 ${CELL_CLS[c.tone]}`}>
                    {r.cell(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}

