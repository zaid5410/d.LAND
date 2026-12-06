"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { Card, EmptyNote, MetricTile, SearchField, Select, SortableHeader, TableScroll, UtilisationIcon } from "@/components/ui";
import { useUrlCopy } from "@/components/ui/use-url-copy";
import { applyFilters, EMPTY_FILTERS, searchInUrl, serialiseFilters, type FilterableParcel } from "@/lib/filters";
import { formatHectares } from "@/lib/format";
import {
  DEFAULT_STATE_VIEW,
  nextStateSort,
  parseStateView,
  registerLinkFor,
  STATE_SORT_KEYS,
  STATE_SORT_LABELS,
  stateBarScale,
  stateRowsShown,
  stateSortText,
  stateViewHref,
  summariseStateTable,
  type IdleParcel,
  type IdleUtilisation,
  type LandFigure,
  type StateSortKey,
  type StateTableRow,
  type StateView,
} from "@/lib/states";

/** What the page needs about one parcel: enough to filter it and count it. */
export type StateSummaryParcel = FilterableParcel & IdleParcel;

interface Props {
  parcels: readonly StateSummaryParcel[];
  ministries: readonly string[];
}

const plural = (n: number) => `${n} ${n === 1 ? "parcel" : "parcels"}`;

/** "2 · 5.8 ha": a figure's parcels and hectares, as the artboard shows them. */
const pairText = (f: LandFigure) => `${f.parcels} · ${formatHectares(f.ha)}`;

const UTILISATION_WORD: Readonly<Record<IdleUtilisation, string>> = { idle: "idle", underutilised: "underutilised" };

/** Right-aligned figure columns; the rest are left-aligned. */
const ALIGN: Readonly<Record<StateSortKey, "left" | "right">> = {
  state: "left",
  idle: "right",
  underutilised: "right",
  combined: "left",
  all: "right",
};

/**
 * A state's idle or underutilised parcels and hectares, linking to the land
 * register filtered to that state, that utilisation and the page's ministry,
 * so the register lists exactly the parcels counted. No link for none.
 */
function FigureLink({ row, utilisation, ministry }: { row: StateTableRow; utilisation: IdleUtilisation; ministry: string | null }) {
  const figure = row[utilisation];
  if (figure.parcels === 0) return <>{pairText(figure)}</>;
  return (
    <Link href={registerLinkFor(row.state, utilisation, ministry)} className="font-semibold">
      <span aria-hidden="true">{pairText(figure)}</span>
      <span className="sr-only">
        {figure.parcels} {UTILISATION_WORD[utilisation]} {figure.parcels === 1 ? "parcel" : "parcels"} in {row.state},{" "}
        {formatHectares(figure.ha)}, open in the land register
      </span>
    </Link>
  );
}

/** Every parcel in a row, and how many of them have no recorded utilisation. */
function AllCell({ figure, unknown }: { figure: LandFigure; unknown: number }) {
  return (
    <td className="px-3 py-2.5 text-right tabular-nums text-body">
      {pairText(figure)}
      {unknown > 0 && <span className="block text-xs text-muted">{unknown} not recorded</span>}
    </td>
  );
}

/** Idle and underutilised hectares as one stacked bar on the page's shared scale, with the value in text. */
function StackedBar({ row, scaleHa }: { row: StateTableRow; scaleHa: number }) {
  const width = (ha: number) => `${scaleHa === 0 ? 0 : (ha / scaleHa) * 100}%`;
  return (
    <div className="flex items-center gap-2.5">
      <div aria-hidden="true" data-testid="bar" className="flex h-3.5 min-w-20 flex-1 gap-px overflow-hidden rounded-[4px] bg-line-soft">
        {row.idle.ha > 0 && <span className="bg-idle" style={{ width: width(row.idle.ha) }} />}
        {row.underutilised.ha > 0 && <span className="bg-under" style={{ width: width(row.underutilised.ha) }} />}
      </div>
      <strong className="w-[72px] shrink-0 text-right tabular-nums">{formatHectares(row.combined.ha)}</strong>
    </div>
  );
}

/**
 * The summary by state (tickets 25 and 31; artboard 5). Reads its view from
 * the URL (D3): the ministry, the state search, "Hide states with none" and
 * the sort, so it must sit inside a `<Suspense>` boundary. The tiles, bars,
 * table and total row all come from `summariseStateTable` over the parcels of
 * the ministry chosen; the search and the switch only choose which states are
 * listed. The Malaysia total row stays last, whatever the sort.
 */
export function IdleByState({ parcels, ministries }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = useMemo(() => parseStateView(searchParams), [searchParams]);
  const shown = useMemo(
    () => applyFilters(parcels, { ...EMPTY_FILTERS, ministry: view.ministry }),
    [parcels, view.ministry],
  );
  const { rows, total } = useMemo(() => summariseStateTable(shown), [shown]);
  const listed = useMemo(() => stateRowsShown(rows, view), [rows, view]);
  const scale = stateBarScale(rows);
  const scope = view.ministry === null ? "All ministries" : `Ministry: ${view.ministry}`;

  // Each control keeps its own copy of its value, so it changes at once and
  // follows the URL when that changes from elsewhere (back button, "clear filters").
  // The URL holds the search trimmed (`parseFilters`), so that is what this box waits for.
  const [q, setQ] = useUrlCopy(view.q, searchInUrl);
  const [ministry, setMinistry] = useUrlCopy(view.ministry ?? "");
  const [hideEmpty, setHideEmpty] = useUrlCopy(view.hideEmpty);

  // The view as the controls show it. New URLs are built from this, not from
  // the URL, so a change made before the last one has reached the URL never
  // undoes it.
  const current: StateView = { ...view, q, ministry: ministry || null, hideEmpty };
  const go = (next: Partial<StateView>) => router.replace(stateViewHref({ ...current, ...next }), { scroll: false });
  const clearHref = stateViewHref({ ...DEFAULT_STATE_VIEW, sort: view.sort });
  const ministryOptions =
    view.ministry !== null && !ministries.includes(view.ministry) ? [...ministries, view.ministry] : ministries;
  const mapHref = view.ministry === null ? "/" : `/?${serialiseFilters({ ...EMPTY_FILTERS, ministry: view.ministry })}`;

  const tiles = [
    {
      key: "idle",
      label: (
        <span className="inline-flex items-center gap-1.5 text-idle-ink">
          <UtilisationIcon utilisation="idle" />
          Idle
        </span>
      ),
      value: formatHectares(total.idle.ha),
      note: plural(total.idle.parcels),
    },
    {
      key: "underutilised",
      label: (
        <span className="inline-flex items-center gap-1.5 text-under-ink">
          <UtilisationIcon utilisation="underutilised" />
          Underutilised
        </span>
      ),
      value: formatHectares(total.underutilised.ha),
      note: plural(total.underutilised.parcels),
    },
    {
      key: "unknown",
      label: (
        <span className="inline-flex items-center gap-1.5">
          <UtilisationIcon utilisation="unknown" />
          Utilisation not recorded
        </span>
      ),
      value: plural(total.unknownParcels),
      note: "Not counted as idle or underutilised",
    },
  ];

  return (
    <>
      <section aria-labelledby="totals-h" className="flex flex-col gap-3">
        <h2 id="totals-h" className="sr-only">
          Malaysia totals
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3.5">
          {tiles.map((t) => (
            <MetricTile key={t.key} data-testid={`tile-${t.key}`} label={t.label} value={t.value} note={t.note}>
              <span className="text-xs text-muted">Malaysia · {scope}</span>
            </MetricTile>
          ))}
        </div>
      </section>

      <section
        aria-label="Filters"
        className="flex flex-col gap-3 rounded-panel border border-line bg-white p-4 shadow-card sm:px-5"
      >
        <form
          role="search"
          aria-label="Filter states"
          onSubmit={(event) => event.preventDefault()}
          className="flex flex-wrap items-end gap-3"
        >
          <SearchField
            id="s-q"
            label="Find a state"
            className="flex-[2_1_220px]"
            active={view.q !== ""}
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              go({ q: event.target.value });
            }}
            placeholder="e.g. Sabah"
          />
          <Select
            id="s-ministry"
            label="Ministry"
            className="flex-[1_1_180px]"
            active={view.ministry !== null}
            value={ministry}
            onChange={(event) => {
              setMinistry(event.target.value);
              go({ ministry: event.target.value || null });
            }}
          >
            <option value="">All ministries</option>
            {ministryOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={hideEmpty}
              onChange={(event) => {
                setHideEmpty(event.target.checked);
                go({ hideEmpty: event.target.checked });
              }}
              className="size-[18px] accent-teal"
            />
            Hide states with none
          </label>
        </form>
        <p role="status" className="text-[13px] text-body">
          Showing {listed.length} of {rows.length} states and territories · summarising {shown.length} of{" "}
          {parcels.length} parcels
        </p>
      </section>

      {shown.length === 0 && (
        <EmptyNote data-testid="empty-parcels">
          No parcels match these filters —{" "}
          <Link href={clearHref} scroll={false} className="font-semibold">
            clear filters
          </Link>
          .
        </EmptyNote>
      )}

      <Card aria-labelledby="table-h" className="flex min-w-0 flex-col">
        <h2 id="table-h" className="sr-only">
          Figures by state
        </h2>
        {/* The caption, shown above the scrolling area so it is never cut off on a phone. */}
        <p aria-hidden="true" data-testid="table-summary" className="px-4 py-3.5 text-[13px] text-body">
          <strong className="tabular-nums text-navy">{listed.length}</strong> states and territories, sorted by{" "}
          {stateSortText(view.sort).toLowerCase()} · {scope} · the Malaysia total stays last
        </p>
        <TableScroll label="Idle and underutilised land by state, scrolls sideways on small screens">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <caption className="sr-only">
              <strong className="tabular-nums text-navy">{listed.length}</strong> states and territories, sorted by{" "}
              {stateSortText(view.sort).toLowerCase()} · {scope} · the Malaysia total stays last
            </caption>
            <thead>
              <tr className="bg-canvas">
                {STATE_SORT_KEYS.map((key) => {
                  const on = view.sort.key === key;
                  const direction = on ? (view.sort.dir === "asc" ? "ascending" : "descending") : "none";
                  const next = nextStateSort(current.sort, key);
                  return (
                    <SortableHeader
                      key={key}
                      label={STATE_SORT_LABELS[key]}
                      direction={direction}
                      nextDirection={next.dir === "asc" ? "ascending" : "descending"}
                      href={stateViewHref({ ...current, sort: next })}
                      replace
                      align={ALIGN[key]}
                      className={
                        key === "state"
                          ? "sticky left-0 z-10 w-[22%] bg-canvas"
                          : key === "combined"
                            ? "w-[30%]"
                            : "w-[16%]"
                      }
                    />
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {listed.map((row) => (
                <tr key={row.state} className="border-t border-line-soft">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2.5 text-left font-semibold">
                    {row.state}
                  </th>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <FigureLink row={row} utilisation="idle" ministry={view.ministry} />
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <FigureLink row={row} utilisation="underutilised" ministry={view.ministry} />
                  </td>
                  <td className="px-3 py-2.5">
                    <StackedBar row={row} scaleHa={scale.ha} />
                  </td>
                  <AllCell figure={row.all} unknown={row.unknownParcels} />
                </tr>
              ))}
              {listed.length === 0 && (
                <tr className="border-t border-line-soft">
                  <td colSpan={STATE_SORT_KEYS.length} data-testid="empty-states" className="px-4 py-8 text-center text-[15px]">
                    No states match these filters —{" "}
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
                  Malaysia
                </th>
                <td className="px-3 py-2.5 text-right tabular-nums">{pairText(total.idle)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{pairText(total.underutilised)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatHectares(total.combined.ha)}</td>
                <AllCell figure={total.all} unknown={total.unknownParcels} />
              </tr>
            </tfoot>
          </table>
        </TableScroll>
      </Card>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-body">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-3.5 rounded-[2px] bg-idle" />
          Idle
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-3.5 rounded-[2px] bg-under" />
          Underutilised
        </span>
        <span data-testid="scale-note">
          {scale.state === null
            ? "No state has idle or underutilised land for these filters."
            : `Bars share one scale (largest: ${scale.state}, ${formatHectares(scale.ha)}).`}{" "}
          <Link href={mapHref}>See them on the map</Link>
        </span>
      </div>
    </>
  );
}
