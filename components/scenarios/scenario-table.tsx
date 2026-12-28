"use client";

import type { ReactNode } from "react";
import { TableScroll } from "@/components/ui";
import { COST_BASIS, type ScenarioColumn } from "@/lib/scenarios";
import { BaselineDelta } from "./baseline-delta";
import { useColumnChoice } from "./column-choice";
import { NonMonetisedImpacts } from "./non-monetised-impacts";
import { CELL_CLS, OptionHeading } from "./option-heading";

function List({ label, items }: { label: string; items: readonly string[] }) {
  if (items.length === 0) return <span className="text-muted">None recorded</span>;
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

/**
 * The side-by-side comparison (ticket 17). Each option is a column, with the
 * retain baseline first. The check boxes choose the options shown here and in
 * the sections below (ColumnChoiceProvider).
 */
export function ScenarioTable() {
  const { columns, baselineId, hidden, visible, toggle } = useColumnChoice();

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
                  {c.id === baselineId && <span className="text-muted"> (baseline, always shown)</span>}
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
                <OptionHeading key={c.id} column={c} />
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

