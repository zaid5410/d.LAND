"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent, type KeyboardEvent } from "react";
import { chipClass, SegmentedToggle } from "@/components/ui";
import { isStateName, type StateName } from "@/lib/config/geography";
import type { MapShadeMode } from "@/lib/config/map";
import { MAP_LINES, MAP_SCALE, MAP_SELECTION, UTILISATION_COLOURS } from "@/lib/config/palette";
import type { ParcelFilters } from "@/lib/filters";
import { formatHectares } from "@/lib/format";
import {
  ALL_VIEW,
  buildStateMapRows,
  CALLOUT_OFFSETS,
  MALAYSIA_GEO,
  MAP_CAPTION,
  MAP_VIEW_LABELS,
  MAP_VIEWBOX,
  MARKER_RADIUS_PX,
  MARKER_SHAPES,
  MARKER_SPACING_PX,
  markerPath,
  moveView,
  panView,
  projectParcels,
  projectStates,
  regionView,
  shadeClass,
  shadeLegend,
  shadeValue,
  spreadPoints,
  stateAccessibleName,
  ZOOM_STEP,
  zoomView,
  type MapBox,
  type MapViewName,
} from "@/lib/map";
import { UTILISATION_LABELS } from "@/lib/overview";
import { summariseIdleByState } from "@/lib/states";
import type { Utilisation } from "@/lib/types";
import { MapIcon, type MapIconName } from "./map-icons";
import { ParcelCard, StatePanel, StateTable, type StateMapParcel } from "./map-panels";

// The interactive state map (ticket 28; ARCHITECTURE.md §10.5, D21). Replaces
// the schematic map. Draws the bundled, simplified Natural Earth outlines
// (lib/geo/) as SVG: no tiles and no request to any other site.
//
// - Each state is shaded by idle plus underutilised hectares (or parcels) in
//   five classes, and is a button: click, tap, or Tab then Enter selects it.
//   Hovering shows its figures in a tooltip; it does not select.
// - Kuala Lumpur, Putrajaya and Labuan are too small to click, so each has a
//   callout bubble, which is its button.
// - Zoom and pan with buttons, by dragging, or with the region buttons.
// - Markers have one shape per utilisation and open a summary card.
// - "View as table" shows the same figures as a table.
// Selecting a state never changes the URL; the page's filters do.

const SHAPES = projectStates(MALAYSIA_GEO);
const SHAPE_BY_NAME = new Map(SHAPES.map((s) => [s.name, s]));

const SHADE_OPTIONS = [
  { value: "hectares", label: "Hectares" },
  { value: "parcels", label: "Parcel count" },
] as const satisfies readonly { value: MapShadeMode; label: string }[];

const LEGEND_TITLE: Readonly<Record<MapShadeMode, string>> = {
  hectares: "Idle and underutilised hectares",
  parcels: "Idle and underutilised parcels",
};

const UTILISATIONS: readonly Utilisation[] = ["idle", "underutilised", "utilised", "unknown"];

/** Below this width the map starts on Peninsular and its zoom and pan buttons sit under it. */
const NARROW_QUERY = "(max-width: 639px)";

function subscribeNarrow(onChange: () => void): () => void {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Pixels a pointer must move before a press becomes a drag (and is no longer a click). */
const DRAG_THRESHOLD_PX = 5;

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  startView: MapBox;
  moved: boolean;
}

function onActivate(handler: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handler();
    }
  };
}

export function StateMap({ parcels, filters }: { parcels: readonly StateMapParcel[]; filters: ParcelFilters }) {
  const headingId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Figures: the same rows feed the shading, the panel and the table.
  const rows = useMemo(() => buildStateMapRows(parcels), [parcels]);
  const rowByName = useMemo(() => new Map(rows.map((r) => [r.state, r])), [rows]);
  const total = useMemo(() => summariseIdleByState(parcels).total, [parcels]);
  const allParcels = useMemo(() => ({ parcels: parcels.length, ha: parcels.reduce((s, p) => s + p.areaHa, 0) }), [parcels]);

  const [mode, setMode] = useState<MapShadeMode>("hectares");
  const [showMarkers, setShowMarkers] = useState(true);
  const [showTable, setShowTable] = useState(false);
  const [hovered, setHovered] = useState<StateName | null>(null);
  const [openParcelId, setOpenParcelId] = useState<string | null>(null);

  // Selection. A state filter in the URL selects that state; picking another
  // state overrides it until the filter changes. The URL never changes here.
  const filterState = filters.state && isStateName(filters.state) ? filters.state : null;
  const [picked, setPicked] = useState<{ forFilter: string | null; state: StateName | null } | null>(null);
  const selected = picked && picked.forFilter === filters.state ? picked.state : filterState;
  const select = useCallback(
    (state: StateName | null) => setPicked({ forFilter: filters.state, state }),
    [filters.state],
  );
  const toggle = (state: StateName) => {
    select(selected === state ? null : state);
    setOpenParcelId(null);
  };

  // The view: All at desktop widths, Peninsular on a phone, until the user moves it.
  const narrow = useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches, () => false);
  const [view, setView] = useState<{ box: MapBox; name: MapViewName | null } | null>(null);
  const defaultName: MapViewName = narrow ? "peninsular" : "all";
  const current = view ?? { box: regionView(defaultName, SHAPES), name: defaultName };
  const go = (box: MapBox, name: MapViewName | null = null) => setView({ box, name });

  // Pixels per SVG unit, so markers and callouts keep their size on screen at any zoom.
  const [size, setSize] = useState({ width: 720, height: 315 });
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [showTable]);
  const pxPerUnit = Math.min(size.width / current.box.width, size.height / current.box.height) || 1;
  const unit = 1 / pxPerUnit;

  // Markers, spread apart at the current zoom.
  const projected = useMemo(() => projectParcels(parcels), [parcels]);
  const spacing = Math.round(MARKER_SPACING_PX * unit * 10) / 10;
  const spread = useMemo(() => spreadPoints(projected.placed.map((p) => p.point), spacing), [projected, spacing]);
  const openParcel = openParcelId ? parcels.find((p) => p.id === openParcelId) : undefined;

  useEffect(() => {
    if (openParcelId) closeRef.current?.focus();
  }, [openParcelId]);

  const closeCard = () => {
    const id = openParcelId;
    setOpenParcelId(null);
    if (id) svgRef.current?.querySelector<SVGGElement>(`[data-parcel-id="${id}"]`)?.focus();
  };

  // Drag to pan. A press that moves less than the threshold stays a click.
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    drag.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, startView: current.box, moved: false };
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    go(moveView(d.startView, -dx * unit, -dy * unit));
  };
  const endDrag = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.moved) {
      // Swallow the click a mouse fires straight after this pointerup, but no
      // later one: after a touch drag no click comes, so clear the flag on the
      // next task or it would swallow the next real tap.
      suppressClick.current = true;
      setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    }
    drag.current = null;
  };

  const tools: { icon: MapIconName; label: string; run: () => void }[] = [
    { icon: "plus", label: "Zoom in", run: () => go(zoomView(current.box, ZOOM_STEP)) },
    { icon: "minus", label: "Zoom out", run: () => go(zoomView(current.box, 1 / ZOOM_STEP)) },
    { icon: "up", label: "Pan up", run: () => go(panView(current.box, 0, -1)) },
    { icon: "left", label: "Pan left", run: () => go(panView(current.box, -1, 0)) },
    { icon: "right", label: "Pan right", run: () => go(panView(current.box, 1, 0)) },
    { icon: "down", label: "Pan down", run: () => go(panView(current.box, 0, 1)) },
    { icon: "reset", label: "Reset view", run: () => go(regionView(defaultName, SHAPES), defaultName) },
  ];
  const tool = (name: MapIconName) => tools.find((t) => t.icon === name)!;
  const toolButton = "grid place-items-center rounded-control border border-field bg-white text-navy-700 hover:bg-line-soft";

  const fill = (state: StateName) => MAP_SCALE[shadeClass(shadeValue(rowByName.get(state)!, mode), mode)]!;
  const hoverRow = hovered ? rowByName.get(hovered) : undefined;
  const selectedShape = selected ? SHAPE_BY_NAME.get(selected) : undefined;
  const legend = shadeLegend(mode);
  const viewScale = current.box.width / ALL_VIEW.width;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3.5 rounded-panel border border-line bg-white p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id={headingId} className="text-xl font-bold text-navy">
            Idle and underutilised land by state
          </h2>
          <span className="text-[13px] text-muted">Illustrative map · all 13 states and 3 federal territories</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedToggle name="map-shade" legend="Shade states by" hideLegend options={SHADE_OPTIONS} value={mode} onChange={setMode} />
          <label className="flex min-h-10 items-center gap-1.5 px-1 text-sm">
            <input type="checkbox" checked={showMarkers} onChange={(e) => setShowMarkers(e.target.checked)} className="size-[18px] accent-teal" />
            Show parcels
          </label>
          <button
            type="button"
            aria-pressed={showTable}
            onClick={() => setShowTable((v) => !v)}
            className="min-h-10 rounded-control border border-field bg-white px-3 text-sm font-semibold text-navy-700 hover:bg-line-soft"
          >
            View as table
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-stretch gap-4">
        <figure className="m-0 flex min-w-0 flex-[999_1_480px] flex-col gap-2.5">
          {showTable ? (
            <StateTable rows={rows} total={total} allParcels={allParcels} selected={selected} onSelect={toggle} />
          ) : (
            <>
              <div className="relative overflow-hidden rounded-card bg-canvas">
                <svg
                  ref={svgRef}
                  viewBox={`${current.box.x} ${current.box.y} ${current.box.width} ${current.box.height}`}
                  role="group"
                  aria-label={`Map of Malaysia's states and federal territories, shaded by ${LEGEND_TITLE[mode].toLowerCase()}. Use Tab to move between states and Enter to select one.`}
                  style={{ "--map-aspect": `${MAP_VIEWBOX.width} / ${MAP_VIEWBOX.height}` } as CSSProperties}
                  className="block aspect-(--map-aspect) h-auto w-full cursor-grab touch-none select-none active:cursor-grabbing max-sm:aspect-[10/11]"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onClickCapture={(e) => {
                    if (suppressClick.current) {
                      suppressClick.current = false;
                      e.stopPropagation();
                      e.preventDefault();
                    }
                  }}
                >
                  {SHAPES.map((s) => {
                    const row = rowByName.get(s.name)!;
                    const territory = s.kind === "federal_territory";
                    return (
                      <path
                        key={s.name}
                        d={s.d}
                        fill={fill(s.name)}
                        fillRule="evenodd"
                        stroke={MAP_LINES.border}
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                        data-state={s.name}
                        className="cursor-pointer hover:stroke-navy hover:[stroke-width:2] focus-visible:stroke-navy focus-visible:[stroke-width:3]"
                        // A territory's callout bubble is its button; its own outline only takes clicks.
                        {...(territory
                          ? { "aria-hidden": true }
                          : {
                              role: "button",
                              tabIndex: 0,
                              "aria-label": stateAccessibleName(row),
                              "aria-pressed": selected === s.name,
                              onKeyDown: onActivate(() => toggle(s.name)),
                              onFocus: () => setHovered(s.name),
                              onBlur: () => setHovered(null),
                            })}
                        onClick={() => toggle(s.name)}
                        onMouseEnter={() => setHovered(s.name)}
                        onMouseLeave={() => setHovered(null)}
                      />
                    );
                  })}

                  {selectedShape && (
                    <g pointerEvents="none" data-testid="selection-outline">
                      <path d={selectedShape.d} fill="none" stroke={MAP_SELECTION.halo} strokeWidth={4} vectorEffect="non-scaling-stroke" />
                      <path d={selectedShape.d} fill="none" stroke={MAP_SELECTION.line} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                    </g>
                  )}

                  {SHAPES.filter((s) => CALLOUT_OFFSETS[s.name]).map((s) => {
                    const c = CALLOUT_OFFSETS[s.name]!;
                    const x = s.centre.x + c.dx * viewScale;
                    const y = s.centre.y + c.dy * viewScale;
                    const r = 7 * unit;
                    const isSelected = selected === s.name;
                    return (
                      <g
                        key={s.name}
                        role="button"
                        tabIndex={0}
                        aria-label={stateAccessibleName(rowByName.get(s.name)!)}
                        aria-pressed={isSelected}
                        data-callout={s.name}
                        className="group cursor-pointer"
                        onClick={() => toggle(s.name)}
                        onKeyDown={onActivate(() => toggle(s.name))}
                        onMouseEnter={() => setHovered(s.name)}
                        onMouseLeave={() => setHovered(null)}
                        onFocus={() => setHovered(s.name)}
                        onBlur={() => setHovered(null)}
                      >
                        <path d={`M${x} ${y}L${s.centre.x} ${s.centre.y}`} stroke={MAP_LINES.leader} strokeWidth={1} vectorEffect="non-scaling-stroke" />
                        {isSelected && <circle cx={x} cy={y} r={r + 3 * unit} fill={MAP_SELECTION.line} stroke={MAP_SELECTION.halo} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
                        <circle
                          cx={x}
                          cy={y}
                          r={r}
                          fill={fill(s.name)}
                          stroke={MAP_LINES.leader}
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                          className="group-hover:stroke-navy group-hover:[stroke-width:2] group-focus-visible:stroke-navy group-focus-visible:[stroke-width:3]"
                        />
                        <text x={x - r - 3 * unit} y={y + 4 * unit} textAnchor="end" fontSize={11.5 * unit} fontWeight={600} fill={MAP_LINES.label} pointerEvents="none">
                          {c.label}
                        </text>
                      </g>
                    );
                  })}

                  {showMarkers &&
                    projected.placed.map(({ parcel }, i) => {
                      const point = spread[i]!;
                      const d = markerPath(parcel.utilisation, point.x, point.y, MARKER_RADIUS_PX * unit);
                      return (
                        <g
                          key={parcel.id}
                          role="button"
                          tabIndex={0}
                          data-parcel-id={parcel.id}
                          aria-label={`Parcel ${parcel.id}, ${parcel.district}, ${parcel.state}: ${UTILISATION_LABELS[parcel.utilisation]} (${MARKER_SHAPES[parcel.utilisation]}), ${formatHectares(parcel.areaHa)}`}
                          aria-haspopup="dialog"
                          className="group cursor-pointer"
                          onClick={() => setOpenParcelId(parcel.id)}
                          onKeyDown={onActivate(() => setOpenParcelId(parcel.id))}
                        >
                          <path d={d} fill="none" stroke={MAP_LINES.markerHalo} strokeWidth={3.5} vectorEffect="non-scaling-stroke" className="group-focus-visible:[stroke-width:6]" />
                          <path d={d} fill={UTILISATION_COLOURS[parcel.utilisation].fill} stroke={MAP_LINES.markerRing} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                        </g>
                      );
                    })}
                </svg>

                {hoverRow && (
                  <div aria-hidden="true" data-testid="map-tooltip" className="pointer-events-none absolute bottom-3 left-3 flex flex-col gap-0.5 rounded-[10px] border border-line bg-white px-3 py-2.5 text-[13px] shadow-card">
                    <strong className="text-sm text-navy">{hoverRow.state}</strong>
                    <span className="tabular-nums">
                      <span className="font-semibold text-idle-ink">Idle</span> {hoverRow.idle.parcels} · {formatHectares(hoverRow.idle.ha)}
                    </span>
                    <span className="tabular-nums">
                      <span className="font-semibold text-under-ink">Underutilised</span> {hoverRow.underutilised.parcels} · {formatHectares(hoverRow.underutilised.ha)}
                    </span>
                  </div>
                )}

                <div className="absolute right-2.5 top-2.5 hidden flex-col gap-1.5 sm:flex">
                  {(["plus", "minus"] as const).map((name) => (
                    <button key={name} type="button" aria-label={tool(name).label} onClick={tool(name).run} className={`${toolButton} size-10`}>
                      <MapIcon name={name} />
                    </button>
                  ))}
                </div>
                <div className="absolute bottom-2.5 right-2.5 hidden grid-cols-[repeat(3,36px)] grid-rows-[repeat(3,36px)] gap-0.5 sm:grid">
                  {(["up", "left", "reset", "right", "down"] as const).map((name) => (
                    <button
                      key={name}
                      type="button"
                      aria-label={tool(name).label}
                      onClick={tool(name).run}
                      className={`${toolButton} ${{ up: "col-start-2", left: "col-start-1 row-start-2", reset: "col-start-2 row-start-2", right: "col-start-3 row-start-2", down: "col-start-2 row-start-3" }[name]}`}
                    >
                      <MapIcon name={name} />
                    </button>
                  ))}
                </div>
              </div>

              {openParcel && <ParcelCard parcel={openParcel} onClose={closeCard} closeRef={closeRef} />}

              <div role="toolbar" aria-label="Zoom and pan" className="flex justify-between gap-1 sm:hidden">
                {tools.map((t) => (
                  <button key={t.icon} type="button" aria-label={t.label} onClick={t.run} className={`${toolButton} h-11 w-10`}>
                    <MapIcon name={t.icon} />
                  </button>
                ))}
              </div>
            </>
          )}

          {!showTable && (
            <div role="group" aria-label="Show a region" className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-body">View</span>
              {(["all", "peninsular", "borneo"] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={current.name === name}
                  onClick={() => go(regionView(name, SHAPES), name)}
                  className={chipClass(current.name === name)}
                >
                  {MAP_VIEW_LABELS[name]}
                </button>
              ))}
            </div>
          )}

          <ul aria-label={`Legend: ${LEGEND_TITLE[mode].toLowerCase()}`} className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-body">
            <li className="font-semibold text-ink">{LEGEND_TITLE[mode]}</li>
            {legend.map((label, i) => (
              <li key={label} className="inline-flex items-center gap-1.5">
                <svg aria-hidden="true" width="18" height="12">
                  <rect x="0.5" y="0.5" width="17" height="11" rx="3" fill={MAP_SCALE[i]} stroke={MAP_LINES.leader} strokeWidth="1" />
                </svg>
                <span className="tabular-nums">{label}</span>
              </li>
            ))}
          </ul>

          {showMarkers && !showTable && (
            <ul aria-label="Marker key" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-body">
              <li className="font-semibold text-ink">Markers</li>
              {UTILISATIONS.map((u) => (
                <li key={u} className="inline-flex items-center gap-1.5">
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
                    <path d={markerPath(u, 9, 9, 5.5)} fill={UTILISATION_COLOURS[u].fill} stroke={MAP_LINES.markerHalo} strokeWidth="1" />
                  </svg>
                  {UTILISATION_LABELS[u]} ({MARKER_SHAPES[u]})
                </li>
              ))}
            </ul>
          )}

          {showMarkers && !showTable && projected.unplaced.length > 0 && (
            <p className="text-[13px] text-body">
              Not on the map (location not recorded): {projected.unplaced.map((p) => `${p.id} (${p.state})`).join(", ")}.
            </p>
          )}

          <figcaption className="text-xs leading-[18px] text-muted">{MAP_CAPTION}</figcaption>
        </figure>

        <StatePanel rows={rows} total={total} selected={selected} parcels={parcels} filters={filters} onClear={() => select(null)} />
      </div>
    </section>
  );
}
