"use client";

import { Pill } from "@/components/ui";
import type { OutcomeComparison } from "@/lib/parcel-edit";

// The outcome preview on the Options and evidence tab (ticket 38;
// ARCHITECTURE.md §10.7, D13). The editor runs the engine in the browser on
// the stored parcel and on the draft, and compareOutcomes() says what changed
// in words. This component only shows that result: it is never stored, and
// the server runs the engine again on the saved parcel. Colour is never the
// only cue: every change is written out ("Gate 1: Restricted → Eligible").
//
// It is not a live region itself (the editor announces a short, debounced
// summary instead), so screen readers are not flooded while typing.

export interface OutcomePreviewProps {
  /** The comparison for a valid draft, or null while the draft has errors. */
  comparison: OutcomeComparison | null;
  /** Shown instead of a guess when the draft is not valid yet. */
  invalidMessage: string;
  /** Prefix for ids, so two copies (wide and narrow layouts) do not clash. */
  idPrefix: string;
}

export function OutcomePreview({ comparison, invalidMessage, idPrefix }: OutcomePreviewProps) {
  const headingId = `${idPrefix}-outcome-heading`;
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-card border border-line bg-white p-4"
      data-testid="outcome-preview"
    >
      <div className="flex flex-col gap-1">
        <h3 id={headingId} className="text-[17px] font-semibold text-navy">
          Outcome preview
        </h3>
        <p className="text-[13px] text-muted">The draft as you edit it, beside the saved outcome. Not saved; for the demonstration only.</p>
      </div>

      {comparison === null ? (
        <p className="rounded-control bg-amber-soft px-3 py-2 text-[13px] font-semibold text-amber-ink" data-testid="outcome-invalid">
          {invalidMessage}
        </p>
      ) : (
        <>
          <dl className="flex flex-col gap-2 text-[13px]">
            <div className="flex flex-col gap-0.5">
              <dt className="font-semibold text-body">Saved outcome</dt>
              <dd className="text-ink" data-testid="outcome-before">
                {comparison.parcel.before}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="font-semibold text-body">Draft outcome</dt>
              <dd className="text-ink" data-testid="outcome-after">
                {comparison.parcel.after}
              </dd>
            </div>
          </dl>

          {comparison.changed ? (
            <div className="flex flex-col gap-1.5" data-testid="outcome-changes">
              <p className="text-[13px] font-semibold text-teal-ink">Changed by this draft:</p>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-body">
                {comparison.parcelChanges.map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {comparison.options
                  .filter((row) => row.changes.length > 0)
                  .map((row) => (
                    <li key={row.optionId} className="break-words">
                      {row.pathway} ({row.optionId}): {row.changes.join("; ")}
                    </li>
                  ))}
              </ul>
            </div>
          ) : (
            <p className="text-[13px] text-body" data-testid="outcome-unchanged">
              No change to the outcome so far.
            </p>
          )}

          <ul className="flex flex-col divide-y divide-line text-[13px]" aria-label="Each option, saved and draft">
            {comparison.options.map((row) => (
              <li key={row.optionId} className="flex flex-col gap-1 py-2" data-testid="outcome-option">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">{row.pathway}</span>
                  <span className="break-all text-muted">{row.optionId}</span>
                  {row.changes.length > 0 && <Pill tone="info">Changed</Pill>}
                </div>
                <p className="text-body">
                  <span className="font-semibold">Saved:</span>{" "}
                  {row.before ? `${row.before.gate1} · ${row.before.gate2}` : "Not saved yet (added in this draft)"}
                </p>
                <p className="text-body">
                  <span className="font-semibold">Draft:</span>{" "}
                  {row.after ? `${row.after.gate1} · ${row.after.gate2}` : "Removed in this draft"}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
