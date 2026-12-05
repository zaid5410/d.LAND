// npm run geo:build -- <path to ne_10m_admin_1_states_provinces.geojson> [--check]
//
// Rebuilds lib/geo/malaysia-states.json, the state outlines the interactive map
// draws (ticket 28, D21), from the Natural Earth source file. lib/geo/SOURCE.md
// says where to download it. The file must be the exact release recorded
// there (its SHA-256 is checked), so the same input always gives the same
// output.
//
// --check rebuilds in memory and fails if the result differs from the bundled
// file, without writing it.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
// mapshaper ships no type definitions; scripts/types/mapshaper.d.ts declares the one call used.
import mapshaper from "mapshaper";
import {
  MAPSHAPER_COMMANDS,
  NATURAL_EARTH_RELEASE,
  serialiseMalaysiaGeo,
  sha256,
  SOURCE_SHA256,
  SOURCE_URL,
  toMalaysiaGeo,
} from "./lib/geo";

const OUTPUT = path.join(process.cwd(), "lib", "geo", "malaysia-states.json");

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const sourcePath = args.find((a) => !a.startsWith("--"));
  if (!sourcePath) {
    throw new Error(`Give the path to the Natural Earth file. Download it from:\n  ${SOURCE_URL}`);
  }

  const source = readFileSync(sourcePath);
  const digest = sha256(source);
  if (digest !== SOURCE_SHA256) {
    throw new Error(`${sourcePath} is not Natural Earth ${NATURAL_EARTH_RELEASE} (SHA-256 ${digest}, expected ${SOURCE_SHA256}).`);
  }

  const out = await mapshaper.applyCommands(MAPSHAPER_COMMANDS, { "in.json": source.toString("utf8") });
  const text = serialiseMalaysiaGeo(toMalaysiaGeo(JSON.parse(String(out["out.json"]))));

  if (check) {
    const bundled = readFileSync(OUTPUT, "utf8");
    if (bundled !== text) throw new Error("lib/geo/malaysia-states.json differs from a fresh build. Run npm run geo:build without --check.");
    console.log(`geo:build --check: lib/geo/malaysia-states.json matches a fresh build (${Buffer.byteLength(text)} bytes).`);
    return;
  }
  writeFileSync(OUTPUT, text);
  console.log(`geo:build: wrote lib/geo/malaysia-states.json (${Buffer.byteLength(text)} bytes).`);
}

main().catch((error: unknown) => {
  console.error(`geo:build failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
