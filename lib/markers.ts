import type { Parcel } from "./types";

// Marker shapes, one per observed utilisation, so colour is never the only cue
// (tickets 28 and 30; ARCHITECTURE.md §10.5). The state map draws them as
// markers and the land register as icons in its chips and pills. Kept apart
// from lib/map.ts, so a page can draw them without the map's outlines.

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
