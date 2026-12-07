import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import {
  ALL_VIEW,
  buildStateMapRows,
  CALLOUT_OFFSETS,
  keepInside,
  MAP_SCALE_UNITS,
  MAP_VIEWBOX,
  MARKER_SHAPES,
  MARKER_SPACING,
  markerPath,
  MAX_ZOOM,
  moveView,
  panView,
  projectLocation,
  projectParcels,
  projectStates,
  regionView,
  SEA_GAP_CUT,
  shadeClass,
  shadeLegend,
  shadeValue,
  spreadPoints,
  stateAccessibleName,
  topStates,
  unplacedNote,
  zoomLevel,
  zoomView,
  type MapBox,
  type MapPoint,
} from "@/lib/map";
import { MAP_CLASS_LIMITS } from "@/lib/config/map";
import { STATE_NAMES } from "@/lib/config/geography";
import { summariseIdleByState } from "@/lib/states";
import { makeParcel } from "./helpers/builders";
import { MALAYSIA_BOUNDS, validateParcels } from "@/lib/validation";
import type { Parcel } from "@/lib/types";
import { stateInfo } from "@/lib/config/geography";

// Ticket 7, rewritten in ticket 28: the state map's projection, views,
// shading and figures (ARCHITECTURE.md §10.5, D21).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;

function inside({ x, y }: { x: number; y: number }): boolean {
  return x >= 0 && x <= MAP_VIEWBOX.width && y >= 0 && y <= MAP_VIEWBOX.height;
}

describe("projectLocation", () => {
  it("places Kuala Lumpur on the peninsula and Kuching and Kota Kinabalu on Borneo", () => {
    expect(projectLocation({ lat: 3.1, lng: 101.6 }).region).toBe("peninsular");
    expect(projectLocation({ lat: 1.5, lng: 110.3 }).region).toBe("borneo");
    expect(projectLocation({ lat: 6.0, lng: 116.1 }).region).toBe("borneo");
  });

  it("puts north higher and east further right", () => {
    const south = projectLocation({ lat: 2.0, lng: 102 });
    const north = projectLocation({ lat: 6.0, lng: 102 });
    const east = projectLocation({ lat: 2.0, lng: 103.5 });
    expect(north.y).toBeLessThan(south.y);
    expect(east.x).toBeGreaterThan(south.x);
  });

  it("draws both regions on one scale, the same in both directions", () => {
    const span = (a: MapPoint, b: MapPoint) => [b.x - a.x, a.y - b.y];
    const peninsula = span(projectLocation({ lat: 2, lng: 101 }), projectLocation({ lat: 3, lng: 102 }));
    const borneo = span(projectLocation({ lat: 2, lng: 112 }), projectLocation({ lat: 3, lng: 113 }));
    for (const value of [...peninsula, ...borneo]) expect(value).toBeCloseTo(MAP_SCALE_UNITS, 6);
  });

  it("draws Borneo to the right of the peninsula, with the sea between them shortened", () => {
    const peninsulaEast = projectLocation({ lat: 2, lng: 104.6 });
    const borneoWest = projectLocation({ lat: 2, lng: 109.5 });
    expect(borneoWest.x).toBeGreaterThan(peninsulaEast.x);
    const drawnGap = (borneoWest.x - peninsulaEast.x) / MAP_SCALE_UNITS;
    expect(drawnGap).toBeCloseTo(109.5 - 104.6 - SEA_GAP_CUT, 5);
    expect(drawnGap).toBeLessThan(1);
  });

  it("keeps every point inside the validation bounds inside the drawing", () => {
    const { minLat, maxLat, minLng, maxLng } = MALAYSIA_BOUNDS;
    for (let lat = minLat; lat <= maxLat + 1e-9; lat += 0.2) {
      for (let lng = minLng; lng <= maxLng + 1e-9; lng += 0.25) {
        expect(inside(projectLocation({ lat, lng })), `${lat}, ${lng}`).toBe(true);
      }
    }
  });

  it("is deterministic and rounded to 0.1 units", () => {
    const point = projectLocation({ lat: 3.1, lng: 101.6 });
    expect(point).toEqual(projectLocation({ lat: 3.1, lng: 101.6 }));
    expect(Number.isInteger(Math.round(point.x * 10 * 1e6) / 1e6)).toBe(true);
    expect(Number.isInteger(Math.round(point.y * 10 * 1e6) / 1e6)).toBe(true);
  });
});

describe("projectParcels", () => {
  const { placed, unplaced } = projectParcels(parcels);

  it("returns parcels with location: null separately", () => {
    expect(unplaced.map((p) => p.id)).toEqual(parcels.filter((p) => p.location === null).map((p) => p.id));
    expect(unplaced.length).toBeGreaterThan(0);
    expect(unplaced.map((p) => p.id)).toContain("DL-SBH-010");
    expect(placed.length + unplaced.length).toBe(parcels.length);
  });

  it("places every located parcel inside the drawing, in input order", () => {
    expect(placed.map((p) => p.parcel.id)).toEqual(parcels.filter((p) => p.location !== null).map((p) => p.id));
    for (const { point } of placed) expect(inside(point)).toBe(true);
  });

  it("draws Sarawak on Borneo and peninsular states on the peninsula", () => {
    const region = (id: string) => placed.find((p) => p.parcel.id === id)?.point.region;
    expect(region("DL-SWK-011")).toBe("borneo");
    expect(region("DL-SEL-001")).toBe("peninsular");
    expect(region("DL-JHR-004")).toBe("peninsular");
  });

  it("draws every parcel on the side of the map its state is on (W.P. Labuan on Borneo)", () => {
    for (const { parcel, point } of placed) expect(point.region, parcel.id).toBe(stateInfo(parcel.state)?.region);
    expect(placed.some(({ parcel, point }) => parcel.state === "W.P. Labuan" && point.region === "borneo")).toBe(true);
  });

  it("does not change its input", () => {
    const before = structuredClone(parcels);
    projectParcels(parcels);
    expect(parcels).toEqual(before);
  });
});

describe("spreadPoints (ticket 14)", () => {
  const at = (x: number, y: number): MapPoint => ({ x, y, region: "peninsular" });

  it("leaves markers that are already apart where they are", () => {
    const points = [at(10, 10), at(100, 100)];
    expect(spreadPoints(points)).toEqual(points);
  });

  it("pushes an overlapping marker away from the earlier one", () => {
    const [a, b] = spreadPoints([at(100, 100), at(105, 100)]);
    expect(a).toEqual(at(100, 100));
    expect(b).toEqual(at(100 + MARKER_SPACING, 100));
  });

  it("separates markers at the same position", () => {
    const [a, b] = spreadPoints([at(50, 50), at(50, 50)]);
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(MARKER_SPACING - 0.1);
  });

  it("clears a dense cluster that pushing alone cannot separate", () => {
    // 25 markers on top of each other: pushing away from one lands on another.
    const placed = spreadPoints(Array.from({ length: 25 }, () => at(80, 150)));
    for (const [i, p] of placed.entries()) {
      for (const q of placed.slice(0, i)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(MARKER_SPACING - 0.1);
    }
    expect(spreadPoints(Array.from({ length: 25 }, () => at(80, 150)))).toEqual(placed);
  });

  it("keeps every marker clear of the others and inside the drawing for the fixture", () => {
    const placed = spreadPoints(projectParcels(parcels).placed.map((p) => p.point));
    for (const [i, p] of placed.entries()) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(MAP_VIEWBOX.width);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(MAP_VIEWBOX.height);
      for (const q of placed.slice(0, i)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(MARKER_SPACING - 0.1);
    }
  });
});

describe("projectStates (ticket 28)", () => {
  const shapes = projectStates();

  it("draws the 16 states and territories, in geography.ts order", () => {
    expect(shapes.map((s) => s.name)).toEqual([...STATE_NAMES]);
    expect(shapes.filter((s) => s.kind === "federal_territory").map((s) => s.name)).toEqual([
      "W.P. Kuala Lumpur",
      "W.P. Putrajaya",
      "W.P. Labuan",
    ]);
  });

  it("puts each state inside the drawing, on its own side of the map", () => {
    for (const s of shapes) {
      expect(s.d, s.name).toMatch(/^M[\d. L]+Z/);
      expect(inside(s.box) && inside({ x: s.box.x + s.box.width, y: s.box.y + s.box.height }), s.name).toBe(true);
      expect(s.region, s.name).toBe(stateInfo(s.name)!.region);
    }
    const borneoWest = Math.min(...shapes.filter((s) => s.region === "borneo").map((s) => s.box.x));
    const peninsulaEast = Math.max(...shapes.filter((s) => s.region === "peninsular").map((s) => s.box.x + s.box.width));
    expect(borneoWest).toBeGreaterThan(peninsulaEast);
  });

  it("gives a callout to each federal territory and to nothing else", () => {
    expect(Object.keys(CALLOUT_OFFSETS).sort()).toEqual(shapes.filter((s) => s.kind === "federal_territory").map((s) => s.name).sort());
  });
});

describe("views: region buttons, zoom and pan (ticket 28)", () => {
  const shapes = projectStates();
  const contains = (view: MapBox, box: MapBox) =>
    box.x >= view.x && box.y >= view.y && box.x + box.width <= view.x + view.width && box.y + box.height <= view.y + view.height;

  it("frames each region's states, and All is the whole drawing", () => {
    expect(regionView("all", shapes)).toEqual(ALL_VIEW);
    const peninsular = regionView("peninsular", shapes);
    const borneo = regionView("borneo", shapes);
    for (const s of shapes) {
      expect(contains(s.region === "peninsular" ? peninsular : borneo, s.box), s.name).toBe(true);
    }
    expect(peninsular.width).toBeLessThan(ALL_VIEW.width / 2);
    expect(contains(peninsular, shapes.find((s) => s.name === "Sabah")!.box)).toBe(false);
  });

  it("zooms in and out around the centre, within its limits", () => {
    const zoomed = zoomView(ALL_VIEW, 2);
    expect(zoomLevel(zoomed)).toBeCloseTo(2, 1);
    expect(zoomed.x + zoomed.width / 2).toBeCloseTo(ALL_VIEW.width / 2, 0);
    expect(zoomView(ALL_VIEW, 1 / 2)).toEqual(ALL_VIEW);
    let view = ALL_VIEW;
    for (let i = 0; i < 20; i++) view = zoomView(view, 2);
    expect(zoomLevel(view)).toBeCloseTo(MAX_ZOOM, 1);
  });

  it("pans by a share of the view, and never out of sight", () => {
    const zoomed = zoomView(ALL_VIEW, 4);
    const east = panView(zoomed, 1, 0);
    expect(east.x).toBeGreaterThan(zoomed.x);
    expect(east.y).toBe(zoomed.y);
    let far = zoomed;
    for (let i = 0; i < 50; i++) far = panView(far, -1, -1);
    expect(far.x + far.width / 2).toBe(0);
    expect(far.y + far.height / 2).toBe(0);
    const dragged = moveView(zoomed, 10_000, 10_000);
    expect(dragged.x + dragged.width / 2).toBeCloseTo(MAP_VIEWBOX.width, 0);
    expect(keepInside(ALL_VIEW)).toEqual(ALL_VIEW);
  });
});

describe("shading (ticket 28)", () => {
  it("has three ascending limits for each mode", () => {
    for (const limits of Object.values(MAP_CLASS_LIMITS)) {
      expect(limits).toHaveLength(3);
      expect([...limits].sort((a, b) => a - b)).toEqual([...limits]);
      expect(limits[0]).toBeGreaterThan(0);
    }
  });

  it("classes hectares: none, under 5, 5 to under 10, 10 to under 20, 20 or more", () => {
    expect([0, 0.1, 4.9, 5, 9.99, 10, 19.9, 20, 250].map((v) => shadeClass(v, "hectares"))).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(shadeClass(4.999999999, "hectares")).toBe(2);
  });

  it("classes parcels: none, 1, 2, 3, 4 or more", () => {
    expect([0, 1, 2, 3, 4, 9].map((v) => shadeClass(v, "parcels"))).toEqual([0, 1, 2, 3, 4, 4]);
  });

  it("labels the legend from the limits", () => {
    expect(shadeLegend("hectares")).toEqual(["None", "Under 5 ha", "5 to under 10 ha", "10 to under 20 ha", "20 ha or more"]);
    expect(shadeLegend("parcels")).toEqual(["None", "1 parcel", "2 parcels", "3 parcels", "4 or more parcels"]);
    expect(shadeLegend("parcels", [3, 5, 10])).toEqual(["None", "1 to 2 parcels", "3 to 4 parcels", "5 to 9 parcels", "10 or more parcels"]);
  });
});

describe("buildStateMapRows (ticket 28)", () => {
  const rows = buildStateMapRows(parcels);
  const summary = summariseIdleByState(parcels);

  it("has the same figures as summariseIdleByState, state by state", () => {
    expect(rows.map((r) => r.state)).toEqual(summary.rows.map((r) => r.state));
    for (const [i, row] of rows.entries()) {
      const { state, idle, underutilised, combined, unknownParcels } = summary.rows[i]!;
      expect({ state: row.state, idle: row.idle, underutilised: row.underutilised, combined: row.combined, unknownParcels: row.unknownParcels }).toEqual({
        state,
        idle,
        underutilised,
        combined,
        unknownParcels,
      });
    }
  });

  it("counts every parcel in each state, and the states add up to the whole list", () => {
    for (const row of rows) {
      const inState = parcels.filter((p) => p.state === row.state);
      expect(row.all.parcels).toBe(inState.length);
      expect(row.all.ha).toBeCloseTo(inState.reduce((s, p) => s + p.areaHa, 0), 9);
    }
    expect(rows.reduce((s, r) => s + r.all.parcels, 0)).toBe(parcels.length);
  });

  it("follows the page's filtered list, and lists all 16 even when empty", () => {
    const kpm = parcels.filter((p) => p.ministry === "KPM");
    expect(buildStateMapRows(kpm).map((r) => r.combined)).toEqual(summariseIdleByState(kpm).rows.map((r) => r.combined));
    const none = buildStateMapRows([]);
    expect(none).toHaveLength(16);
    expect(none.every((r) => r.all.parcels === 0 && shadeClass(shadeValue(r, "hectares"), "hectares") === 0)).toBe(true);
  });

  it("shades by idle plus underutilised hectares or parcels", () => {
    const row = buildStateMapRows([
      makeParcel({ id: "DL-JHR-901", state: "Johor", utilisation: "idle", areaHa: 3 }),
      makeParcel({ id: "DL-JHR-902", state: "Johor", utilisation: "underutilised", areaHa: 4 }),
      makeParcel({ id: "DL-JHR-903", state: "Johor", utilisation: "utilised", areaHa: 50 }),
    ]).find((r) => r.state === "Johor")!;
    expect(shadeValue(row, "hectares")).toBe(7);
    expect(shadeValue(row, "parcels")).toBe(2);
    expect(row.all).toEqual({ parcels: 3, ha: 57 });
  });

  it("gives each state a full accessible name", () => {
    const row = buildStateMapRows([
      makeParcel({ id: "DL-JHR-901", state: "Johor", utilisation: "idle", areaHa: 1 }),
      makeParcel({ id: "DL-JHR-902", state: "Johor", utilisation: "underutilised", areaHa: 16.54 }),
    ]).find((r) => r.state === "Johor")!;
    expect(stateAccessibleName(row)).toBe(
      "Johor: 17.5 hectares idle or underutilised. Idle: 1 parcel, 1.0 hectare. Underutilised: 1 parcel, 16.5 hectares.",
    );
  });

  it("names the two states with the most idle plus underutilised hectares", () => {
    const top = topStates(rows);
    expect(top).toHaveLength(2);
    const sorted = [...summary.rows].sort((a, b) => b.combined.ha - a.combined.ha);
    expect(top.map((r) => r.state)).toEqual(sorted.slice(0, 2).map((r) => r.state));
    expect(topStates(buildStateMapRows([]))).toEqual([]);
  });
});

describe("markerPath (ticket 28)", () => {
  it("draws a different shape for each utilisation", () => {
    const paths = (["idle", "underutilised", "utilised", "unknown"] as const).map((u) => markerPath(u, 10, 10, 5));
    expect(new Set(paths).size).toBe(4);
    expect(paths[0]).toContain("a5 5"); // circle: arcs
    expect(paths[2]).toMatch(/h10v10h-10Z$/); // square
    expect(Object.values(MARKER_SHAPES)).toEqual(["circle", "diamond", "square", "triangle"]);
  });
});

describe("unplacedNote (ticket 36)", () => {
  const synthetic = { id: "DL-SBH-010", state: "Sabah", estimated: false };
  const lot = (n: number) => ({ id: `DL-WPK-0${n}`, state: "W.P. Kuala Lumpur", estimated: true });

  it("is null when every parcel is on the map", () => {
    expect(unplacedNote([])).toBeNull();
  });

  it("names synthetic parcels and counts estimated lots, so the note stays short", () => {
    expect(unplacedNote([synthetic])).toBe("Not on the map (location not recorded): DL-SBH-010 (Sabah).");
    expect(unplacedNote([lot(41)])).toBe("Not on the map (location not recorded): 1 estimated lot, which has no location.");
    expect(unplacedNote([synthetic, lot(41), lot(42)])).toBe(
      "Not on the map (location not recorded): DL-SBH-010 (Sabah), and 2 estimated lots, which have no location.",
    );
    expect(unplacedNote([lot(41), lot(42)])).not.toContain("DL-WPK");
  });
});
