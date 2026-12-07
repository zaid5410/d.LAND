import geoData from "./malaysia-states.json";

// Whether a point lies inside a state's outline (ticket 37; ARCHITECTURE.md
// §9.1, §9.4). Uses the same bundled, simplified Natural Earth outlines as the
// state map (ticket 28, D21), so a location an administrator saves always
// shows inside its own state on the map.
//
// Pure, with no React, Next.js or database: validation (layer 1) uses it.

interface OutlineState {
  name: string;
  /** Polygons of rings, each a flat [lng, lat, lng, lat, …] list. */
  polygons: number[][][];
}

const STATES = (geoData as { states: OutlineState[] }).states;

/**
 * Even-odd ray casting over every ring of the state's polygons, so a hole
 * (Selangor's holes for Kuala Lumpur and Putrajaya) counts as outside. A name
 * that is not one of the 16 states and federal territories is never inside.
 */
export function isInsideState(state: string, lng: number, lat: number): boolean {
  const shape = STATES.find((s) => s.name === state);
  if (!shape) return false;
  let inside = false;
  for (const polygon of shape.polygons) {
    for (const ring of polygon) {
      const n = ring.length / 2;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = ring[2 * i]!;
        const yi = ring[2 * i + 1]!;
        const xj = ring[2 * j]!;
        const yj = ring[2 * j + 1]!;
        if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
  }
  return inside;
}
