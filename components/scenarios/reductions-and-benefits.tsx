"use client";

import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import { GATE1_STATUS_LABELS } from "@/lib/assessment";
import {
  BENEFITS_NOTE,
  EMISSION_LABELS,
  formatDifference,
  MEASURED_REDUCTIONS,
  NO_BENEFITS,
  possibleFutureReductions,
  reductionsNote,
} from "@/lib/carbon";
import type { ScenarioColumn } from "@/lib/scenarios";
import { useColumnChoice } from "./column-choice";

/** "Repurpose", with "(Restricted at Gate 1)" when the option is blocked: a lower estimate does not unblock it. */
function OptionName({ column }: { column: ScenarioColumn }) {
  return (
    <h4 className="font-semibold text-ink">
      {column.name}
      {column.gate1Status !== "eligible" && (
        <span className="font-normal text-red-ink"> ({GATE1_STATUS_LABELS[column.gate1Status]} at Gate 1)</span>
      )}
    </h4>
  );
}

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2.5 rounded-control bg-canvas px-3.5 py-3">
      <h3 id={id} className="text-[15px] font-bold text-navy">
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * The three kinds of result (ticket 46, D32), each under its own heading and
 * never added together. Nothing measured can be entered before D26, so the
 * first part is fixed text. The others follow the page's column choice.
 */
export function ReductionsAndBenefits() {
  const { columns, visible, baselineId } = useColumnChoice();
  const compared = visible.filter((c) => c.id !== baselineId);
  return (
    <Card aria-labelledby="red-h" className="flex flex-col gap-3 p-5" data-testid="reductions">
      <h2 id="red-h" className="text-lg font-bold text-navy">
        Reductions and benefits
      </h2>
      <p className="text-sm text-body">{BENEFITS_NOTE}</p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-3 text-sm">
        <Part id="red-measured" title="Measured operational reductions">
          <p className="text-body">{MEASURED_REDUCTIONS}</p>
        </Part>
        <Part id="red-future" title="Possible future reductions (modelled)">
          {compared.length === 0 ? (
            <p className="text-body">
              {columns.length > 1 ? "Every option other than retain is hidden." : "Not compared: this parcel has no option other than retain."}
            </p>
          ) : (
            compared.map((c) => {
              const reductions = possibleFutureReductions(c.emissions);
              const note = reductionsNote(c.emissions);
              return (
                <div key={c.id} className="flex flex-col gap-1">
                  <OptionName column={c} />
                  {reductions.length > 0 && (
                    <ul aria-label={`Possible future reductions of ${c.name}`} className="flex list-disc flex-col gap-0.5 pl-[18px] text-body">
                      {reductions.map((r) => (
                        <li key={r.source}>
                          {EMISSION_LABELS[r.source]}: {formatDifference(-r.tonnes, r.source)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {note !== null && <p className="text-body">{note}</p>}
                </div>
              );
            })
          )}
        </Part>
        <Part id="red-resilience" title="Climate resilience benefits">
          {visible.map((c) => (
            <div key={c.id} className="flex flex-col gap-1">
              <OptionName column={c} />
              {c.resilienceBenefits.length === 0 ? (
                <p className="text-body">{NO_BENEFITS}</p>
              ) : (
                <ul aria-label={`Climate resilience benefits of ${c.name}`} className="flex list-disc flex-col gap-0.5 pl-[18px] text-body">
                  {c.resilienceBenefits.map((x, i) => (
                    <li key={`${x}-${i}`} className="break-words">
                      {x}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </Part>
      </div>
    </Card>
  );
}
