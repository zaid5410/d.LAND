import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STATE_NAMES } from "@/lib/config/geography";
import { MALAYSIA_GEO } from "@/lib/map";
import { MALAYSIA_BOUNDS } from "@/lib/validation";
import { ISO_TO_STATE, serialiseMalaysiaGeo, toMalaysiaGeo } from "@/scripts/lib/geo";

// Ticket 28 (D21): the bundled state outlines in lib/geo/ and the pure half of
// npm run geo:build (lib/geo/SOURCE.md).

const FILE = join(process.cwd(), "lib", "geo", "malaysia-states.json");

describe("lib/geo/malaysia-states.json", () => {
  it("holds exactly the 16 states and federal territories, named and ordered as geography.ts", () => {
    expect(MALAYSIA_GEO.states.map((s) => s.name)).toEqual([...STATE_NAMES]);
  });

  it("gives each its own ISO 3166-2 code", () => {
    for (const state of MALAYSIA_GEO.states) expect(ISO_TO_STATE[state.iso]).toBe(state.name);
    expect(new Set(MALAYSIA_GEO.states.map((s) => s.iso)).size).toBe(16);
  });

  it("has at least one polygon per state, and rings of at least 3 points inside Malaysia's bounds", () => {
    const { minLat, maxLat, minLng, maxLng } = MALAYSIA_BOUNDS;
    for (const state of MALAYSIA_GEO.states) {
      expect(state.polygons.length, state.name).toBeGreaterThan(0);
      for (const ring of state.polygons.flat()) {
        expect(ring.length % 2, state.name).toBe(0);
        expect(ring.length / 2, state.name).toBeGreaterThanOrEqual(3);
        for (let i = 0; i < ring.length; i += 2) {
          expect(ring[i]!).toBeGreaterThanOrEqual(minLng);
          expect(ring[i]!).toBeLessThanOrEqual(maxLng);
          expect(ring[i + 1]!).toBeGreaterThanOrEqual(minLat);
          expect(ring[i + 1]!).toBeLessThanOrEqual(maxLat);
        }
      }
    }
  });

  it("is small (about 9 KB) and names its public-domain source", () => {
    const text = readFileSync(FILE, "utf8");
    expect(Buffer.byteLength(text)).toBeLessThan(12_000);
    expect(MALAYSIA_GEO.source).toMatch(/^Natural Earth .*public domain/);
  });

  it("is written exactly as the build script writes it", () => {
    expect(readFileSync(FILE, "utf8")).toBe(serialiseMalaysiaGeo(MALAYSIA_GEO));
  });
});

describe("toMalaysiaGeo", () => {
  const square = (lng: number, lat: number) => [
    [lng, lat],
    [lng + 0.1, lat],
    [lng + 0.1, lat + 0.1],
    [lng, lat],
  ];
  const feature = (iso: string) => ({
    properties: { iso_3166_2: iso },
    geometry: { type: "Polygon" as const, coordinates: [square(101.12345, 3.98765) as [number, number][]] },
  });
  const all = Object.keys(ISO_TO_STATE).map(feature);

  it("names, orders and rounds the features, dropping each ring's closing point", () => {
    const geo = toMalaysiaGeo({ features: [...all].reverse() });
    expect(geo.states.map((s) => s.name)).toEqual([...STATE_NAMES]);
    expect(geo.states[0]!.polygons).toEqual([[[101.123, 3.988, 101.223, 3.988, 101.223, 4.088]]]);
  });

  it("fails if a state is missing", () => {
    expect(() => toMalaysiaGeo({ features: all.slice(1) })).toThrow(/Missing from the source: Johor/);
  });

  it("fails on an unknown or repeated code", () => {
    expect(() => toMalaysiaGeo({ features: [...all, feature("MY-99")] })).toThrow(/Unexpected ISO 3166-2 code "MY-99"/);
    expect(() => toMalaysiaGeo({ features: [...all, feature("MY-01")] })).toThrow(/Johor \(MY-01\) appears twice/);
  });
});
