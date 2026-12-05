import { STATES, type StateName } from "./config/geography";
import { MAP_CLASS_LIMITS, type MapShadeMode } from "./config/map";
import geoData from "./geo/malaysia-states.json";
import { serialiseFilters, type ParcelFilters } from "./filters";
import { OUTCOME_LABELS } from "./overview";
import { summariseIdleByState, type IdleFigures, type LandFigure } from "./states";
import type { Outcome, Parcel } from "./types";

// The interactive state map's pure helpers (ticket 28; ARCHITECTURE.md §10.5, D21).
//
// One linear projection draws Peninsular Malaysia and Borneo side by side on
// the same scale, with the South China Sea between them shortened. It is
// illustrative: the outlines are simplified Natural Earth boundaries
// (lib/geo/SOURCE.md) and the parcel positions are synthetic. Every point
// inside MALAYSIA_BOUNDS lands inside the drawing. No React, no I/O.

// ---------------------------------------------------------------------------
// Bundled outlines

/** One state or federal territory: polygons of rings, each a flat [lng, lat, lng, lat, …] list. */
export interface GeoState {
  name: StateName;
  /** ISO 3166-2 code, as Natural Earth gives it. */
  iso: string;
  polygons: number[][][];
}

export interface MalaysiaGeo {
  source: string;
  states: GeoState[];
}

/** The simplified outlines of the 16 states and federal territories, in `geography.ts` order. */
export const MALAYSIA_GEO = geoData as MalaysiaGeo;

// ---------------------------------------------------------------------------
// Projection

export type MapRegion = "peninsular" | "borneo";

/** Longitudes at or above this are drawn on the Borneo side. */
export const BORNEO_MIN_LNG = 107;

/** SVG units per degree, the same in both regions and in both directions. */
export const MAP_SCALE_UNITS = 52;

/**
 * Degrees of sea taken out between the peninsula and Borneo, so the two sit
 * side by side: about 4.9° of open sea is drawn as about 0.8°.
 */
export const SEA_GAP_CUT = 4.1;

const PAD = 10;
/**
 * Extra sea drawn west of the peninsula, in SVG units: room in the Strait of
 * Malacca for the Kuala Lumpur and Putrajaya callouts and their labels.
 */
const WEST_SEA = 80;
const WEST = 99.6;
const NORTH = 7.4;
const SOUTH = 0.8;
const EAST = 119.3;

/** The whole drawing, in SVG units. */
export const MAP_VIEWBOX = {
  width: Math.ceil(WEST_SEA + 2 * PAD + (EAST - WEST - SEA_GAP_CUT) * MAP_SCALE_UNITS),
  height: Math.ceil(2 * PAD + (NORTH - SOUTH) * MAP_SCALE_UNITS),
} as const;

export interface MapPoint {
  x: number;
  y: number;
  region: MapRegion;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Projects one location to SVG coordinates, rounded to 0.1 units and kept
 * inside the drawing. Latitudes in Malaysia are within 8° of the equator, so
 * the east–west stretch of a plain longitude–latitude grid is under 1% and is
 * not corrected.
 */
export function projectLocation(location: { lat: number; lng: number }): MapPoint {
  const region: MapRegion = location.lng >= BORNEO_MIN_LNG ? "borneo" : "peninsular";
  const lng = region === "borneo" ? location.lng - SEA_GAP_CUT : location.lng;
  const x = WEST_SEA + PAD + (lng - WEST) * MAP_SCALE_UNITS;
  const y = PAD + (NORTH - location.lat) * MAP_SCALE_UNITS;
  return {
    x: round1(clamp(x, 0, MAP_VIEWBOX.width)),
    y: round1(clamp(y, 0, MAP_VIEWBOX.height)),
    region,
  };
}

export interface ProjectedParcels<T> {
  /** Parcels with a location, in input order, with their map position. */
  placed: { parcel: T; point: MapPoint }[];
  /** Parcels with `location: null`, which have no marker. */
  unplaced: T[];
}

/** Splits parcels into those drawn on the map and those without a location. */
export function projectParcels<T extends Pick<Parcel, "location">>(parcels: readonly T[]): ProjectedParcels<T> {
  const placed: ProjectedParcels<T>["placed"] = [];
  const unplaced: T[] = [];
  for (const parcel of parcels) {
    if (parcel.location === null) unplaced.push(parcel);
    else placed.push({ parcel, point: projectLocation(parcel.location) });
  }
  return { placed, unplaced };
}

// ---------------------------------------------------------------------------
// State shapes

export interface StateShape {
  name: StateName;
  region: MapRegion;
  kind: "state" | "federal_territory";
  /** SVG path data, drawn with `fill-rule: evenodd` (Selangor has holes for two territories). */
  d: string;
  /** Bounding box of the shape, in SVG units. */
  box: MapBox;
  /** Centre of the bounding box, where a callout's leader line points. */
  centre: { x: number; y: number };
}

/** A rectangle in SVG units: also a view (an SVG viewBox). */
export interface MapBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Projects every state's outline to SVG path data, in `geography.ts` order. */
export function projectStates(geo: MalaysiaGeo = MALAYSIA_GEO): StateShape[] {
  return geo.states.map((state) => {
    const info = STATES.find((s) => s.name === state.name);
    if (!info) throw new RangeError(`Unknown state "${state.name}" in the map outlines`);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const parts: string[] = [];
    for (const polygon of state.polygons) {
      for (const ring of polygon) {
        const points: string[] = [];
        for (let i = 0; i + 1 < ring.length; i += 2) {
          const { x, y } = projectLocation({ lng: ring[i]!, lat: ring[i + 1]! });
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
          points.push(`${x} ${y}`);
        }
        parts.push(`M${points.join("L")}Z`);
      }
    }
    const box = { x: minX, y: minY, width: round1(maxX - minX), height: round1(maxY - minY) };
    return {
      name: state.name,
      region: info.region,
      kind: info.kind,
      d: parts.join(""),
      box,
      centre: { x: round1(minX + box.width / 2), y: round1(minY + box.height / 2) },
    };
  });
}

// ---------------------------------------------------------------------------
// Views: region buttons, zoom and pan

export type MapViewName = "all" | MapRegion;

export const MAP_VIEW_LABELS: Readonly<Record<MapViewName, string>> = {
  all: "All of Malaysia",
  peninsular: "Peninsular",
  borneo: "Sabah and Sarawak",
};

/** The whole drawing. */
export const ALL_VIEW: MapBox = { x: 0, y: 0, width: MAP_VIEWBOX.width, height: MAP_VIEWBOX.height };

/** How far in the map zooms: a view is never narrower than this share of the whole. */
export const MAX_ZOOM = 8;

/** Each zoom button press zooms by this factor. */
export const ZOOM_STEP = 1.5;

/** Each pan button press moves the view by this share of its width or height. */
export const PAN_STEP = 0.2;

/** The view for a region button: the region's states with a margin, or the whole drawing. */
export function regionView(name: MapViewName, shapes: readonly StateShape[]): MapBox {
  if (name === "all") return ALL_VIEW;
  const boxes = shapes.filter((s) => s.region === name).map((s) => s.box);
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  const margin = 0.04 * Math.max(maxX - minX, maxY - minY);
  return keepInside({
    x: round1(minX - margin),
    y: round1(minY - margin),
    width: round1(maxX - minX + 2 * margin),
    height: round1(maxY - minY + 2 * margin),
  });
}

/** Keeps a view's centre over the drawing, so the map can never be panned out of sight. */
export function keepInside(view: MapBox): MapBox {
  const cx = clamp(view.x + view.width / 2, 0, MAP_VIEWBOX.width);
  const cy = clamp(view.y + view.height / 2, 0, MAP_VIEWBOX.height);
  return { x: round1(cx - view.width / 2), y: round1(cy - view.height / 2), width: view.width, height: view.height };
}

/**
 * Zooms around the view's centre. `factor` above 1 zooms in. The view is
 * never wider than the whole drawing nor narrower than 1/MAX_ZOOM of it.
 */
export function zoomView(view: MapBox, factor: number): MapBox {
  const width = clamp(view.width / factor, ALL_VIEW.width / MAX_ZOOM, ALL_VIEW.width);
  const scale = width / view.width;
  const height = view.height * scale;
  return keepInside({
    x: view.x + (view.width - width) / 2,
    y: view.y + (view.height - height) / 2,
    width: round1(width),
    height: round1(height),
  });
}

/** Moves the view by a share of its own size: `dx` 1 moves one PAN_STEP to the east. */
export function panView(view: MapBox, dx: number, dy: number): MapBox {
  return keepInside({ ...view, x: view.x + dx * PAN_STEP * view.width, y: view.y + dy * PAN_STEP * view.height });
}

/** Moves the view by a distance in SVG units (dragging the map moves the view the other way). */
export function moveView(view: MapBox, dxUnits: number, dyUnits: number): MapBox {
  return keepInside({ ...view, x: view.x + dxUnits, y: view.y + dyUnits });
}

/** How far the view is zoomed in: 1 for the whole drawing. */
export function zoomLevel(view: MapBox): number {
  return ALL_VIEW.width / view.width;
}

// ---------------------------------------------------------------------------
// Shading

/** The five shading classes: 0 (none) to 4 (most). */
export type ShadeClass = 0 | 1 | 2 | 3 | 4;

/**
 * The class of a value: 0 for none, then 1 to 4 by MAP_CLASS_LIMITS. Values
 * are compared at two decimal places, so a sum such as 4.999999999 ha is
 * classed as 5 ha.
 */
export function shadeClass(value: number, mode: MapShadeMode, limits = MAP_CLASS_LIMITS[mode]): ShadeClass {
  const v = Math.round(value * 100) / 100;
  if (v <= 0) return 0;
  return (1 + limits.filter((limit) => v >= limit).length) as ShadeClass;
}

/** The legend's label for each class, from the limits. */
export function shadeLegend(mode: MapShadeMode, limits = MAP_CLASS_LIMITS[mode]): string[] {
  const [a, b, c] = limits;
  if (mode === "hectares") {
    return ["None", `Under ${a} ha`, `${a} to under ${b} ha`, `${b} to under ${c} ha`, `${c} ha or more`];
  }
  const count = (n: number) => `${n} ${n === 1 ? "parcel" : "parcels"}`;
  const range = (from: number, to: number) => (to - from === 1 ? count(from) : `${from} to ${count(to - 1)}`);
  return ["None", range(1, a), range(a, b), range(b, c), `${c} or more parcels`];
}

// ---------------------------------------------------------------------------
// Figures by state: the map, its panel and its table all read these rows

/** The parcel fields the map reads. */
export type MapParcel = Pick<Parcel, "id" | "state" | "areaHa" | "utilisation" | "location">;

export interface StateMapRow extends IdleFigures {
  state: StateName;
  kind: "state" | "federal_territory";
  /** Every parcel in the state, whatever its utilisation. */
  all: LandFigure;
}

/**
 * One row per state or federal territory, in `geography.ts` order, with the
 * figures of `summariseIdleByState` unchanged and every parcel's total added.
 * The parcels are the page's filtered list.
 */
export function buildStateMapRows(parcels: readonly MapParcel[]): StateMapRow[] {
  const { rows } = summariseIdleByState(parcels);
  return rows.map((row) => {
    const inState = parcels.filter((p) => p.state === row.state);
    return {
      ...row,
      kind: STATES.find((s) => s.name === row.state)!.kind,
      all: { parcels: inState.length, ha: inState.reduce((sum, p) => sum + p.areaHa, 0) },
    };
  });
}

/** The value a state is shaded by. */
export function shadeValue(row: IdleFigures, mode: MapShadeMode): number {
  return mode === "hectares" ? row.combined.ha : row.combined.parcels;
}

function hectaresWords(ha: number): string {
  const value = (Math.round(ha * 10) / 10).toFixed(1);
  return `${value} ${value === "1.0" ? "hectare" : "hectares"}`;
}

function parcelsWords(n: number): string {
  return `${n} ${n === 1 ? "parcel" : "parcels"}`;
}

/**
 * A state's full accessible name on the map, for example "Johor: 26.6
 * hectares idle or underutilised. Idle: 2 parcels, 10.1 hectares.
 * Underutilised: 1 parcel, 16.5 hectares."
 */
export function stateAccessibleName(row: StateMapRow): string {
  return (
    `${row.state}: ${hectaresWords(row.combined.ha)} idle or underutilised. ` +
    `Idle: ${parcelsWords(row.idle.parcels)}, ${hectaresWords(row.idle.ha)}. ` +
    `Underutilised: ${parcelsWords(row.underutilised.parcels)}, ${hectaresWords(row.underutilised.ha)}.`
  );
}

/** The (up to) two states holding the most idle plus underutilised hectares, largest first. */
export function topStates(rows: readonly StateMapRow[], count = 2): StateMapRow[] {
  return [...rows]
    .filter((r) => r.combined.ha > 0)
    .sort((a, b) => b.combined.ha - a.combined.ha || a.state.localeCompare(b.state, "en"))
    .slice(0, count);
}

// ---------------------------------------------------------------------------
// Federal territory callouts

/**
 * Where each federal territory's callout bubble sits, as an offset from the
 * territory's centre in SVG units at the whole-map view: Kuala Lumpur and
 * Putrajaya out in the Strait of Malacca, Labuan out in the South China Sea.
 */
export const CALLOUT_OFFSETS: Readonly<Partial<Record<StateName, { dx: number; dy: number; label: string }>>> = {
  "W.P. Kuala Lumpur": { dx: -62, dy: -14, label: "Kuala Lumpur" },
  "W.P. Putrajaya": { dx: -56, dy: 20, label: "Putrajaya" },
  "W.P. Labuan": { dx: -34, dy: -30, label: "Labuan" },
};

// ---------------------------------------------------------------------------
// Markers

/** Marker radius on screen, in CSS pixels, whatever the zoom. */
export const MARKER_RADIUS_PX = 6;

/** Closest two marker centres may be, in CSS pixels on screen. */
export const MARKER_SPACING_PX = 13;

/** spreadPoints' default spacing, in SVG units. */
export const MARKER_SPACING = 19;

/** Rings searched around a marker that pushing could not clear (see spreadPoints). */
const SEARCH_RINGS = 12;

/**
 * Moves markers apart so none hides another. Markers are taken in order; each
 * one that is closer than `spacing` to an earlier one is pushed directly away
 * from it (straight right when they coincide) until it is clear, and kept
 * inside the drawing. In a dense cluster, pushing away from one marker can
 * land on another; if the marker is still not clear after 20 pushes, the
 * nearest clear spot on rings around its original position is used instead.
 * Deterministic and pure: the same input always gives the same positions.
 * The map calls it again at each zoom, with the spacing in SVG units, so
 * markers move back towards their own positions as the map zooms in.
 */
export function spreadPoints(points: readonly MapPoint[], spacing: number = MARKER_SPACING): MapPoint[] {
  const out: MapPoint[] = [];
  const clashWith = (x: number, y: number) => out.find((p) => Math.hypot(p.x - x, p.y - y) < spacing - 0.05);
  const r = (v: number) => Math.round(v * 100) / 100;
  for (const original of points) {
    let { x, y } = original;
    for (let attempt = 0; attempt < 20; attempt++) {
      const clash = clashWith(x, y);
      if (!clash) break;
      const dx = x - clash.x;
      const dy = y - clash.y;
      const distance = Math.hypot(dx, dy);
      const [ux, uy] = distance === 0 ? [1, 0] : [dx / distance, dy / distance];
      x = r(clamp(clash.x + ux * spacing, 0, MAP_VIEWBOX.width));
      y = r(clamp(clash.y + uy * spacing, 0, MAP_VIEWBOX.height));
    }
    if (clashWith(x, y)) {
      // Ring k has radius k × spacing and 6k evenly spaced spots, so
      // neighbouring spots on a ring are themselves about `spacing` apart.
      search: for (let ring = 1; ring <= SEARCH_RINGS; ring++) {
        const steps = 6 * ring;
        for (let step = 0; step < steps; step++) {
          const angle = (2 * Math.PI * step) / steps;
          const cx = r(original.x + ring * spacing * Math.cos(angle));
          const cy = r(original.y + ring * spacing * Math.sin(angle));
          if (cx < 0 || cx > MAP_VIEWBOX.width || cy < 0 || cy > MAP_VIEWBOX.height) continue;
          if (!clashWith(cx, cy)) {
            x = cx;
            y = cy;
            break search;
          }
        }
      }
    }
    out.push({ ...original, x, y });
  }
  return out;
}

/** SVG path data for a marker: one shape per utilisation, so colour is never the only cue. */
export function markerPath(utilisation: Parcel["utilisation"], x: number, y: number, r: number): string {
  const n = (v: number) => Math.round(v * 100) / 100;
  switch (utilisation) {
    case "idle": // circle
      return `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
    case "underutilised": {
      // diamond
      const k = r * 1.35;
      return `M${n(x)} ${n(y - k)}L${n(x + k)} ${n(y)}L${n(x)} ${n(y + k)}L${n(x - k)} ${n(y)}Z`;
    }
    case "utilised": // square
      return `M${n(x - r)} ${n(y - r)}h${n(2 * r)}v${n(2 * r)}h${n(-2 * r)}Z`;
    case "unknown": // triangle
      return `M${n(x)} ${n(y - r * 1.3)}L${n(x + r * 1.25)} ${n(y + r)}L${n(x - r * 1.25)} ${n(y + r)}Z`;
  }
}

/** The shape each utilisation's marker has, for the key and accessible text. */
export const MARKER_SHAPES: Readonly<Record<Parcel["utilisation"], string>> = {
  idle: "circle",
  underutilised: "diamond",
  utilised: "square",
  unknown: "triangle",
};

// ---------------------------------------------------------------------------
// Links and words

/** The caption under the map, naming its source. */
export const MAP_CAPTION =
  "Illustrative map, not an authoritative boundary or cadastral map. State outlines simplified from Natural Earth admin-1 (public domain). Parcel positions are synthetic and approximate.";

/**
 * The land register filtered to one state, keeping the page's other filters,
 * so the register lists the parcels the panel shows.
 */
export function registerHrefForState(filters: ParcelFilters, state: StateName): string {
  return `/land?${serialiseFilters({ ...filters, state })}`;
}

/** The marker card's line on the parcel's outcome: "Suggested for review: Repurpose" or "Further review needed". */
export function outcomeSentence(outcome: Outcome): string {
  return outcome === "further_review" ? "Further review needed" : `Suggested for review: ${OUTCOME_LABELS[outcome]}`;
}
