import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { MAP_VIEWBOX, MARKER_SPACING, projectLocation, projectParcels, spreadPoints, type MapPoint } from "@/lib/map";
import { MALAYSIA_BOUNDS, validateParcels } from "@/lib/validation";
import type { Parcel } from "@/lib/types";
import { stateInfo } from "@/lib/config/geography";

// Ticket 7: schematic map projection (ARCHITECTURE.md §10.5).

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

  it("puts north higher and east further right within each region", () => {
    const south = projectLocation({ lat: 2.0, lng: 102 });
    const north = projectLocation({ lat: 6.0, lng: 102 });
    const east = projectLocation({ lat: 2.0, lng: 103.5 });
    expect(north.y).toBeLessThan(south.y);
    expect(east.x).toBeGreaterThan(south.x);
  });

  it("draws Borneo to the right of the peninsula", () => {
    const peninsulaEast = projectLocation({ lat: 2, lng: 104.6 });
    const borneoWest = projectLocation({ lat: 2, lng: 109.5 });
    expect(borneoWest.x).toBeGreaterThan(peninsulaEast.x);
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
    expect(Number.isInteger(point.x * 10)).toBe(true);
    expect(Number.isInteger(point.y * 10)).toBe(true);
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
