"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { Card, EmptyNote, SearchField, SegmentedToggle, Select, SortableHeader, TableScroll } from "@/components/ui";
import { useUrlCopy } from "@/components/ui/use-url-copy";
import { applyFilters, EMPTY_FILTERS, searchInUrl, type FilterableParcel } from "@/lib/filters";
import { formatHectares, formatPercent } from "@/lib/format";
import {
  DEFAULT_MINISTRY_VIEW,
  MINISTRY_SORT_KEYS,
  ministryRegisterLink,
  ministryRowsShown,
  ministrySortLabel,
  ministrySortText,
  ministryViewHref,
  nextMinistrySort,
  parseMinistryView,
  shareInUnit,
  summariseByMinistry,
  UTILISATION_LETTERS,
  utilisationSplit,
  type MinistryFigures,
  type MinistryParcel,
  type MinistrySortKey,
  type MinistryUnit,
  type MinistryView,
} from "@/lib/ministries";
import { UTILISATION_LABELS } from "@/lib/overview";
import type { Utilisation } from "@/lib/types";

/** What the page needs about one parcel: enough to filter it and count it. */
export type MinistrySummaryParcel = FilterableParcel & MinistryParcel;

interface Props {
  parcels: readonly MinistrySummaryParcel[];
  states: readonly string[];
}

const UNITS: readonly { value: MinistryUnit; label: string }[] = [
  { value: "ha", label: "Hectares" },
  { value: "parcels", label: "Parcels" },
];

const ALIGN: Readonly<Record<MinistrySortKey, "left" | "right">> = {
  ministry: "left",
  parcels: "right",
  ha: "right",
  utilisation: "left",
  share: "right",
};

/** Column widths from 640 px; below it the ministry column stays narrow, so the figures beside it show. */
const WIDTH: Readonly<Record<MinistrySortKey, string>> = {
  ministry: "w-[150px] sm:w-[32%]",
  parcels: "sm:w-[11%]",
  ha: "sm:w-[12%]",
  utilisation: "sm:w-[31%]",
  share: "sm:w-[14%]",
};

/** The theme background for each utilisation's part of a bar and its key. */
const SEGMENT_BG: Readonly<Record<Utilisation, string>> = {
  idle: "bg-idle",
  underutilised: "bg-under",
  utilised: "bg-utilised",
  unknown: "bg-unknown",
};

/** The key below the table names "unknown" as not recorded (§11). */
const PART_LABELS: Readonly<Record<Utilisation, string>> = { ...UTILISATION_LABELS, unknown: "Not recorded" };

/** A share to one decimal place, or a dash when there is nothing to share. */
const shareText = (value: number | null) => (value === null ? "—" : formatPercent(value, 1));

const valueText = (value: number, unit: MinistryUnit) => (unit === "ha" ? formatHectares(value) : String(value));

/**
 * A row's 100% bar, split by utilisation in the unit chosen, with the split in
 * text below it. The bar is decorative; the text says the same, with a letter
 * keyed below the table for each part, and screen readers hear the full words.
 */
function SplitBar({ figures, unit }: { figures: MinistryFigures; unit: MinistryUnit }) {
  const parts = utilisationSplit(figures, unit);
  if (parts.length === 0) return <span className="text-muted">None</span>;
  return (
    <>
      <div aria-hidden="true" data-testid="bar" className="flex h-3.5 gap-px overflow-hidden rounded-[4px] bg-line-soft">
        {parts.map((p) => (
          <span key={p.utilisation} className={SEGMENT_BG[p.utilisation]} style={{ width: `${p.percent}%` }} />
        ))}
      </div>
      <span data-testid="split" className="mt-1 block text-xs text-body tabular-nums">
        <span aria-hidden="true">
          {parts.map((p) => `${UTILISATION_LETTERS[p.utilisation]} ${valueText(p.value, unit)}`).join(" · ")}
        </span>
        <span className="sr-only">
          {parts
            .map((p) => `${PART_LABELS[p.utilisation]} ${unit === "ha" ? formatHectares(p.value) : `${p.value} ${p.value === 1 ? "parcel" : "parcels"}`}`)
            .join(", ")}
        </span>
      </span>
    </>
  );
}

/**
 * The ministry summary (tickets 24 and 31; artboard 6), for administrators.
 * Reads its view from the URL (D3): the state, the ministry search, the
 * hectares/parcels toggle and the sort, so it must sit inside a `<Suspense>`
 * boundary. The rows and the total row come from `summariseByMinistry` over
 * the parcels of the state chosen; the search only chooses which ministries
 * are listed, and the total row, always last, stays the total of every
 * ministry.
 */
export function LandByMinistry({ parcels, states }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = useMemo(() => parseMinistryView(searchParams), [searchParams]);
  const shown = useMemo(() => applyFilters(parcels, { ...EMPTY_FILTERS, state: view.state }), [parcels, view.state]);
  const { rows, total } = useMemo(() => summariseByMinistry(shown), [shown]);
  const listed = useMemo(() => ministryRowsShown(rows, view), [rows, view]);
  const scope = view.state === null ? "all states" : view.state;

  // Each control keeps its own copy of its value, so it changes at once and
  // follows the URL when that changes from elsewhere (back button, "clear filters").
  // The URL holds the search trimmed (`parseFilters`), so that is what this box waits for.
  const [q, setQ] = useUrlCopy(view.q, searchInUrl);
  const [state, setState] = useUrlCopy(view.state ?? "");
  const [unit, setUnit] = useUrlCopy(view.unit);

  // The view as the controls show it. New URLs are built from this, not from
  // the URL, so a change made before the last one has reached the URL never
  // undoes it.
  const current: MinistryView = { ...view, q, state: state || null, unit };
  const go = (next: Partial<MinistryView>) => router.replace(ministryViewHref({ ...current, ...next }), { scroll: false });
  const clearHref = ministryViewHref({ ...DEFAULT_MINISTRY_VIEW, unit, sort: view.sort });
  const stateOptions = view.state !== null && !states.includes(view.state) ? [...states, view.state] : states;

  return (
    <>
      <section
        aria-label="Filters"
        className="flex flex-col gap-3 rounded-panel border border-line bg-white p-4 shadow-card sm:px-5"
      >
        <form
          role="search"
          aria-label="Filter ministries"
          onSubmit={(event) => event.preventDefault()}
          className="flex flex-wrap items-end gap-3"
        >
          <SearchField
            id="m-q"
            label="Find a ministry"
            className="flex-[2_1_240px]"
            active={view.q !== ""}
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              go({ q: event.target.value });
            }}
            placeholder="Code or name, e.g. KKM or Health"
          />
          <Select
            id="m-state"
            label="State or territory"
            className="flex-[1_1_200px]"
            active={view.state !== null}
            value={state}
            onChange={(event) => {
              setState(event.target.value);
              go({ state: event.target.value || null });
            }}
          >
            <option value="">All states and territories</option>
            {stateOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
          <SegmentedToggle
            name="m-unit"
            legend="Bars and shares in"
            options={UNITS}
            value={unit}
            onChange={(next) => {
              setUnit(next);
              go({ unit: next });
            }}
          />
        </form>
        <p role="status" className="text-[13px] text-body">
          Showing {listed.length} of {rows.length} ministries · summarising {shown.length} of {parcels.length} parcels
        </p>
      </section>

      {shown.length === 0 && (
        <EmptyNote data-testid="empty-state">
          No parcels match these filters —{" "}
          <Link href={clearHref} scroll={false} className="font-semibold">
            clear filters
          </Link>
          .
        </EmptyNote>
      )}

      <Card aria-labelledby="table-h" className="flex min-w-0 flex-col">
        <h2 id="table-h" className="sr-only">
          Figures by ministry
        </h2>
        {/* The caption, shown above the scrolling area so it is never cut off on a phone. */}
        <p aria-hidden="true" data-testid="table-summary" className="px-4 py-3.5 text-[13px] text-body">
          <strong className="tabular-nums text-navy">{listed.length}</strong>{" "}
          {listed.length === 1 ? "ministry" : "ministries"} · {scope} ·{" "}
          <span className="tabular-nums">
            {total.parcels} {total.parcels === 1 ? "parcel" : "parcels"}, {formatHectares(total.ha)}
          </span>{" "}
          · sorted by {ministrySortText(view.sort, view.unit).toLowerCase()} · shares are rounded, so they may not
          add up to exactly 100%
        </p>
        <TableScroll label="Land by ministry, scrolls sideways on small screens">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <caption className="sr-only">
              <strong className="tabular-nums text-navy">{listed.length}</strong>{" "}
              {listed.length === 1 ? "ministry" : "ministries"} · {scope} ·{" "}
              <span className="tabular-nums">
                {total.parcels} {total.parcels === 1 ? "parcel" : "parcels"}, {formatHectares(total.ha)}
              </span>{" "}
              · sorted by {ministrySortText(view.sort, view.unit).toLowerCase()} · shares are rounded, so they may not
              add up to exactly 100%
            </caption>
            <thead>
              <tr className="bg-canvas">
                {MINISTRY_SORT_KEYS.map((key) => {
                  const on = view.sort.key === key;
                  const next = nextMinistrySort(current.sort, key);
                  return (
                    <SortableHeader
                      key={key}
                      label={ministrySortLabel(key, view.unit)}
                      direction={on ? (view.sort.dir === "asc" ? "ascending" : "descending") : "none"}
                      nextDirection={next.dir === "asc" ? "ascending" : "descending"}
                      href={ministryViewHref({ ...current, sort: next })}
                      replace
                      align={ALIGN[key]}
                      className={`${WIDTH[key]} ${key === "ministry" ? "sticky left-0 z-10 bg-canvas" : ""}`}
                    />
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {listed.map((row) => (
                <tr key={row.code} className="border-t border-line-soft">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 w-[150px] max-w-[150px] bg-white px-3 py-2.5 text-left font-normal sm:w-auto sm:max-w-none"
                  >
                    <strong className="block">{row.code}</strong>
                    <span className="block text-xs text-muted">{row.nameEn}</span>
                  </th>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <Link href={ministryRegisterLink(row.code, view.state)} className="font-semibold">
                      <span aria-hidden="true">{row.parcels}</span>
                      <span className="sr-only">
                        {row.parcels} {row.parcels === 1 ? "parcel" : "parcels"} held by {row.nameEn} ({row.code}), open
                        in the land register
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatHectares(row.ha)}</td>
                  <td className="px-3 py-2.5">
                    <SplitBar figures={row} unit={view.unit} />
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {shareText(shareInUnit(row, view.unit))}
                  </td>
                </tr>
              ))}
              {listed.length === 0 && (
                <tr className="border-t border-line-soft">
                  <td colSpan={MINISTRY_SORT_KEYS.length} data-testid="empty-ministries" className="px-4 py-8 text-center text-[15px]">
                    {rows.length === 0 ? "No ministry has land here" : "No ministries match these filters"} —{" "}
                    <Link href={clearHref} replace scroll={false} className="font-semibold">
                      clear filters
                    </Link>
                    .
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-line bg-canvas font-semibold">
                <th scope="row" className="sticky left-0 z-10 bg-canvas px-3 py-2.5 text-left">
                  All ministries
                </th>
                <td className="px-3 py-2.5 text-right tabular-nums">{total.parcels}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatHectares(total.ha)}</td>
                <td className="px-3 py-2.5 font-normal">
                  <SplitBar figures={total} unit={view.unit} />
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{shareText(shareInUnit(total, view.unit))}</td>
              </tr>
            </tfoot>
          </table>
        </TableScroll>
      </Card>

      <ul aria-label="Key to the bars" className="flex flex-wrap gap-x-4 gap-y-2 text-[13px] text-body">
        {(Object.keys(SEGMENT_BG) as Utilisation[]).map((u) => (
          <li key={u} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-2.5 w-3.5 rounded-[2px] ${SEGMENT_BG[u]}`} />
            {PART_LABELS[u]} ({UTILISATION_LETTERS[u]})
          </li>
        ))}
      </ul>
    </>
  );
}
