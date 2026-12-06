"use client";

import Link from "next/link";
import { useId, type RefObject } from "react";
import { Button, ButtonLink, Pill, TableScroll, type Tone } from "@/components/ui";
import type { StateName } from "@/lib/config/geography";
import type { ParcelFilters } from "@/lib/filters";
import { formatHectares } from "@/lib/format";
import { outcomeSentence, registerHrefForState, topStates, type StateMapRow } from "@/lib/map";
import { UTILISATION_LABELS, type OverviewParcel } from "@/lib/overview";
import { unknownNote, type IdleFigures, type LandFigure } from "@/lib/states";
import type { Utilisation } from "@/lib/types";

// The state map's side panel, parcel card and table view (ticket 28; §10.5).

/** The parcel fields the map shows. */
export type StateMapParcel = Pick<
  OverviewParcel,
  "id" | "state" | "district" | "ministry" | "areaHa" | "utilisation" | "location" | "outcome" | "estimated"
>;

export const UTILISATION_TONE: Readonly<Record<Utilisation, Tone>> = {
  idle: "idle",
  underutilised: "underutilised",
  utilised: "utilised",
  unknown: "neutral",
};

function count(n: number): string {
  return `${n} ${n === 1 ? "parcel" : "parcels"}`;
}

/** "2 · 10.1 ha" */
export function figureText(f: LandFigure): string {
  return `${f.parcels} · ${formatHectares(f.ha)}`;
}

function FigureTiles({ figures }: { figures: IdleFigures }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="flex flex-col gap-0.5 rounded-[10px] bg-idle-soft px-3 py-2.5 text-idle-ink">
        <span className="text-[13px] font-semibold">Idle</span>
        <span className="text-[22px] font-bold tabular-nums">{formatHectares(figures.idle.ha)}</span>
        <span className="text-[13px] tabular-nums">{count(figures.idle.parcels)}</span>
      </div>
      <div className="flex flex-col gap-0.5 rounded-[10px] bg-under-soft px-3 py-2.5 text-under-ink">
        <span className="text-[13px] font-semibold">Underutilised</span>
        <span className="text-[22px] font-bold tabular-nums">{formatHectares(figures.underutilised.ha)}</span>
        <span className="text-[13px] tabular-nums">{count(figures.underutilised.parcels)}</span>
      </div>
    </div>
  );
}

/**
 * The panel beside the map: the selected state's figures and parcels, or the
 * figures for every parcel shown. Its heading and figures are in a polite
 * live region, so choosing a state is announced.
 */
export function StatePanel({
  rows,
  total,
  selected,
  parcels,
  filters,
  onClear,
}: {
  rows: readonly StateMapRow[];
  total: IdleFigures;
  selected: StateName | null;
  parcels: readonly StateMapParcel[];
  filters: ParcelFilters;
  onClear: () => void;
}) {
  const row = selected ? rows.find((r) => r.state === selected) : undefined;
  const inState = row ? parcels.filter((p) => p.state === row.state) : [];
  const top = topStates(rows);

  return (
    <aside aria-label="Selected state" className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 rounded-card border border-line bg-canvas p-[18px]">
      <div aria-live="polite" aria-atomic="true" className="flex flex-col gap-3">
        {row ? (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-muted">Selected</span>
                <h3 className="text-[22px] font-bold text-navy">{row.state}</h3>
              </div>
            </div>
            <FigureTiles figures={row} />
            <p className="text-[13px] text-body tabular-nums">
              All federal parcels here: {count(row.all.parcels)} · {formatHectares(row.all.ha)}.
              {row.unknownParcels > 0 && ` ${unknownNote(row.unknownParcels)}`}
            </p>
          </>
        ) : (
          <>
            <h3 className="text-lg font-bold text-navy">All parcels shown</h3>
            <FigureTiles figures={total} />
            <p className="text-sm leading-[21px] text-body">
              Select a state on the map, or in the table view, to see its parcels.{" "}
              {top.length === 0
                ? "None of the parcels shown is idle or underutilised."
                : `${top.map((r) => `${r.state} (${formatHectares(r.combined.ha)})`).join(" and ")} ${top.length === 1 ? "holds" : "hold"} the most idle and underutilised land.`}
            </p>
          </>
        )}
      </div>

      {row && (
        <>
          <Button variant="secondary" size="sm" onClick={onClear} className="self-start">
            Clear selection
          </Button>
          {inState.length > 0 && (
            <ul aria-label={`Parcels in ${row.state}`} className="flex flex-col border-t border-line">
              {inState.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 border-b border-line py-2 text-[13px]">
                  <span className="flex min-w-0 flex-col">
                    <Link href={`/assessment/${p.id}`} className="font-semibold tabular-nums">
                      {p.id}
                    </Link>
                    <span className="text-muted">
                      {p.district} · {p.ministry}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-0.5">
                    <Pill tone={UTILISATION_TONE[p.utilisation]} className="text-xs">
                      {UTILISATION_LABELS[p.utilisation]}
                    </Pill>
                    <span className="text-muted tabular-nums">{formatHectares(p.areaHa)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <ButtonLink href={registerHrefForState(filters, row.state)} size="sm">
              Open {row.state} in the land register
            </ButtonLink>
            <Link href={filters.ministry ? `/states?ministry=${encodeURIComponent(filters.ministry)}` : "/states"} className="text-sm font-semibold">
              Compare states
            </Link>
          </div>
        </>
      )}
    </aside>
  );
}

/** The summary card for one parcel, opened from its marker. It sits under the map, so it never hides the map or its buttons. */
export function ParcelCard({
  parcel,
  onClose,
  closeRef,
}: {
  parcel: StateMapParcel;
  onClose: () => void;
  closeRef: RefObject<HTMLButtonElement | null>;
}) {
  const titleId = useId();
  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      className="flex flex-col gap-1.5 rounded-card border border-line bg-white px-4 py-3.5 text-sm shadow-card"
    >
      <div className="flex items-center justify-between gap-2">
        <strong id={titleId} className="text-[15px] text-navy tabular-nums">
          Parcel {parcel.id}
        </strong>
        <button
          ref={closeRef}
          type="button"
          aria-label={`Close the summary of parcel ${parcel.id}`}
          onClick={onClose}
          className="grid size-9 place-items-center rounded-[6px] bg-line-soft text-ink hover:bg-line"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <span className="text-body">
        {parcel.district}, {parcel.state} · {parcel.ministry}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <Pill tone={UTILISATION_TONE[parcel.utilisation]} className="text-xs">
          {UTILISATION_LABELS[parcel.utilisation]}
        </Pill>
        <span className="text-[13px] text-body tabular-nums">{formatHectares(parcel.areaHa)}</span>
      </div>
      <span className="text-[13px] text-info-ink">{outcomeSentence(parcel.outcome)}</span>
      <Link href={`/assessment/${parcel.id}`} className="font-semibold">
        Open the assessment for {parcel.id}
      </Link>
    </div>
  );
}

/** The table view: the same figures as the map, as its text alternative. */
export function StateTable({
  rows,
  total,
  allParcels,
  selected,
  onSelect,
}: {
  rows: readonly StateMapRow[];
  total: IdleFigures;
  allParcels: LandFigure;
  selected: StateName | null;
  onSelect: (state: StateName) => void;
}) {
  const cell = "px-2.5 py-2 text-right tabular-nums";
  return (
    <TableScroll label="State table">
      <table className="w-full min-w-[600px] border-collapse text-sm">
        <caption className="px-3.5 py-3 text-left font-semibold text-navy">Idle and underutilised land by state (table view of the map)</caption>
        <thead>
          <tr className="bg-line-soft text-left">
            <th scope="col" className="px-3.5 py-2.5">
              State or territory
            </th>
            <th scope="col" className="px-2.5 py-2.5 text-right">
              Idle (parcels · ha)
            </th>
            <th scope="col" className="px-2.5 py-2.5 text-right">
              Underutilised (parcels · ha)
            </th>
            <th scope="col" className="px-2.5 py-2.5 text-right">
              Idle and underutilised (ha)
            </th>
            <th scope="col" className="px-2.5 py-2.5 text-right">
              All parcels (parcels · ha)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.state} className={`border-t border-line ${r.state === selected ? "bg-teal-wash" : ""}`}>
              <th scope="row" className="px-3.5 py-1 text-left font-medium">
                <button
                  type="button"
                  aria-pressed={r.state === selected}
                  onClick={() => onSelect(r.state)}
                  className="min-h-9 text-left text-teal underline underline-offset-2 hover:text-teal-hover"
                >
                  {r.state}
                </button>
              </th>
              <td className={cell}>{figureText(r.idle)}</td>
              <td className={cell}>{figureText(r.underutilised)}</td>
              <td className={`${cell} font-semibold`}>{formatHectares(r.combined.ha)}</td>
              <td className={cell}>{figureText(r.all)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-line bg-canvas font-semibold">
            <th scope="row" className="px-3.5 py-2 text-left">
              Malaysia
            </th>
            <td className={cell}>{figureText(total.idle)}</td>
            <td className={cell}>{figureText(total.underutilised)}</td>
            <td className={cell}>{formatHectares(total.combined.ha)}</td>
            <td className={cell}>{figureText(allParcels)}</td>
          </tr>
        </tbody>
      </table>
    </TableScroll>
  );
}
