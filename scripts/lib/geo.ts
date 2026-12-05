import { createHash } from "node:crypto";
import { STATE_NAMES, type StateName } from "../../lib/config/geography";
import type { GeoState, MalaysiaGeo } from "../../lib/map";

// The pure half of `npm run geo:build` (ticket 28, D21; lib/geo/SOURCE.md).
// scripts/build-geo.ts simplifies the Natural Earth file with mapshaper; this
// module checks the source and turns mapshaper's GeoJSON into the compact
// form bundled in lib/geo/malaysia-states.json.

/** The Natural Earth release the bundled outlines are built from. */
export const NATURAL_EARTH_RELEASE = "v5.1.2";

/** Where that release's file can be downloaded (the GitHub copy of the release tag). */
export const SOURCE_URL = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NATURAL_EARTH_RELEASE}/geojson/ne_10m_admin_1_states_provinces.geojson`;

/** SHA-256 of that file, so a rebuild from any other file is refused. */
export const SOURCE_SHA256 = "22d0e3ad85eb3e27f17cabf8ba2d50e554fbc27a87796ff891d958185da62fb5";

/** Share of points Visvalingam simplification keeps (mapshaper `-simplify`). */
export const SIMPLIFY_KEEP = "10%";

/** Islands smaller than this are dropped (Langkawi, Penang, Tioman and Labuan stay). */
export const MIN_ISLAND_KM2 = 40;

/** Decimal places kept in each longitude and latitude (about 100 m). */
export const COORDINATE_DECIMALS = 3;

/** The mapshaper commands, reading `in.json` and writing `out.json`. */
export const MAPSHAPER_COMMANDS = [
  "-i in.json",
  `-filter "adm0_a3 === 'MYS'"`,
  "-filter-fields iso_3166_2",
  "-explode",
  `-filter-islands min-area=${MIN_ISLAND_KM2}km2 remove-empty`,
  "-dissolve iso_3166_2",
  `-simplify visvalingam weighted ${SIMPLIFY_KEEP} keep-shapes`,
  `-o out.json format=geojson precision=${10 ** -COORDINATE_DECIMALS}`,
].join(" ");

/** Natural Earth's ISO 3166-2 code for each state, to the name `geography.ts` uses. */
export const ISO_TO_STATE: Readonly<Record<string, StateName>> = {
  "MY-01": "Johor",
  "MY-02": "Kedah",
  "MY-03": "Kelantan",
  "MY-04": "Melaka",
  "MY-05": "Negeri Sembilan",
  "MY-06": "Pahang",
  "MY-07": "Pulau Pinang",
  "MY-08": "Perak",
  "MY-09": "Perlis",
  "MY-10": "Selangor",
  "MY-11": "Terengganu",
  "MY-12": "Sabah",
  "MY-13": "Sarawak",
  "MY-14": "W.P. Kuala Lumpur",
  "MY-15": "W.P. Labuan",
  "MY-16": "W.P. Putrajaya",
};

export function sha256(text: string | Buffer): string {
  return createHash("sha256").update(text).digest("hex");
}

type Position = [number, number];
interface Feature {
  properties: { iso_3166_2?: unknown } | null;
  geometry: { type: "Polygon"; coordinates: Position[][] } | { type: "MultiPolygon"; coordinates: Position[][][] } | null;
}

function round(value: number): number {
  const f = 10 ** COORDINATE_DECIMALS;
  return Math.round(value * f) / f;
}

/** One ring as a flat [lng, lat, lng, lat, …] list, without the closing repeat of the first point. */
function flatRing(ring: readonly Position[]): number[] {
  const points = ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1] ? ring.slice(0, -1) : ring;
  return points.flatMap(([lng, lat]) => [round(lng), round(lat)]);
}

/**
 * Turns mapshaper's simplified GeoJSON into the bundled form: one entry per
 * state or federal territory, in `geography.ts` order, named exactly as the
 * data names them. Throws if a code is unknown, missing or repeated, so the
 * bundle always holds the 16 and nothing else.
 */
export function toMalaysiaGeo(geojson: { features: readonly Feature[] }): MalaysiaGeo {
  const byName = new Map<StateName, GeoState>();
  for (const feature of geojson.features) {
    const iso = String(feature.properties?.iso_3166_2 ?? "");
    const name = ISO_TO_STATE[iso];
    if (!name) throw new Error(`Unexpected ISO 3166-2 code "${iso}" in the Malaysian features`);
    if (byName.has(name)) throw new Error(`${name} (${iso}) appears twice`);
    if (!feature.geometry) throw new Error(`${name} (${iso}) has no geometry`);
    const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    byName.set(name, { name, iso, polygons: polygons.map((rings) => rings.map(flatRing)) });
  }
  const missing = STATE_NAMES.filter((name) => !byName.has(name));
  if (missing.length > 0) throw new Error(`Missing from the source: ${missing.join(", ")}`);
  return {
    source: `Natural Earth 1:10m admin-1 states and provinces ${NATURAL_EARTH_RELEASE} (public domain), simplified`,
    states: STATE_NAMES.map((name) => byName.get(name)!),
  };
}

/** The bundled file's text: one state per line, so a rebuild's diff is readable. */
export function serialiseMalaysiaGeo(geo: MalaysiaGeo): string {
  const lines = geo.states.map((s) => `    ${JSON.stringify(s)}`);
  return `{\n  "source": ${JSON.stringify(geo.source)},\n  "states": [\n${lines.join(",\n")}\n  ]\n}\n`;
}
