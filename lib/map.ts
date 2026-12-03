import type { Parcel } from "./types";

// Projection for the schematic map (ARCHITECTURE.md §10.5, D9).
//
// Two linear projections place illustrative lat/lng points on a 600 × 300
// SVG: Peninsular Malaysia on the left, Sabah and Sarawak (Borneo) on the
// right. It is schematic: positions are approximate and are never parcel
// boundaries. Every point inside MALAYSIA_BOUNDS lands inside the drawing.

export const MAP_VIEWBOX = { width: 600, height: 300 } as const;

export type MapRegion = "peninsular" | "borneo";

interface RegionProjection {
  /** Geographic box, in degrees. */
  geo: { minLng: number; maxLng: number; minLat: number; maxLat: number };
  /** Where that box is drawn, in SVG units (y grows downwards). */
  svg: { left: number; right: number; top: number; bottom: number };
}

/** Longitudes at or above this are drawn on the Borneo side. */
export const BORNEO_MIN_LNG = 107;

export const MAP_REGIONS: Readonly<Record<MapRegion, RegionProjection>> = {
  peninsular: {
    geo: { minLng: 99.6, maxLng: 104.6, minLat: 1.2, maxLat: 6.8 },
    svg: { left: 24, right: 162, top: 33, bottom: 277 },
  },
  borneo: {
    geo: { minLng: 109.5, maxLng: 119.3, minLat: 0.8, maxLat: 7.4 },
    svg: { left: 309, right: 569, top: 18, bottom: 280 },
  },
};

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
 * inside the drawing.
 */
export function projectLocation(location: { lat: number; lng: number }): MapPoint {
  const region: MapRegion = location.lng >= BORNEO_MIN_LNG ? "borneo" : "peninsular";
  const { geo, svg } = MAP_REGIONS[region];
  const x = svg.left + ((location.lng - geo.minLng) / (geo.maxLng - geo.minLng)) * (svg.right - svg.left);
  const y = svg.bottom - ((location.lat - geo.minLat) / (geo.maxLat - geo.minLat)) * (svg.bottom - svg.top);
  return {
    x: round1(clamp(x, 0, MAP_VIEWBOX.width)),
    y: round1(clamp(y, 0, MAP_VIEWBOX.height)),
    region,
  };
}

export interface ProjectedParcels<T> {
  /** Parcels with a location, in input order, with their map position. */
  placed: { parcel: T; point: MapPoint }[];
  /** Parcels with `location: null`, listed beside the map as "location not recorded". */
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

/** Closest two marker centres may be, in SVG units (markers have radius 9). */
export const MARKER_SPACING = 19;

/**
 * Moves markers apart so none hides another's number. Markers are taken in
 * order; each one that is closer than `spacing` to an earlier one is pushed
 * directly away from it (straight right when they coincide) until it is clear,
 * and kept inside the drawing. Deterministic and pure: the same input always
 * gives the same positions. Positions stay schematic either way.
 */
export function spreadPoints(points: readonly MapPoint[], spacing: number = MARKER_SPACING): MapPoint[] {
  const out: MapPoint[] = [];
  for (const original of points) {
    let { x, y } = original;
    for (let attempt = 0; attempt < 20; attempt++) {
      const clash = out.find((p) => Math.hypot(p.x - x, p.y - y) < spacing - 0.05);
      if (!clash) break;
      const dx = x - clash.x;
      const dy = y - clash.y;
      const distance = Math.hypot(dx, dy);
      const [ux, uy] = distance === 0 ? [1, 0] : [dx / distance, dy / distance];
      x = round1(clamp(clash.x + ux * spacing, 0, MAP_VIEWBOX.width));
      y = round1(clamp(clash.y + uy * spacing, 0, MAP_VIEWBOX.height));
    }
    out.push({ ...original, x, y });
  }
  return out;
}
