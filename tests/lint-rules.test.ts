import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Checks the ESLint dependency rules from ARCHITECTURE.md §5 (ticket 1).
const eslint = new ESLint({ cwd: process.cwd() });

async function restrictedImports(filePath: string, source: string): Promise<string[]> {
  const [result] = await eslint.lintText(source, { filePath });
  return (result?.messages ?? [])
    .filter((m) => m.ruleId === "no-restricted-imports")
    .map((m) => m.message);
}

describe("layer rules: lib/ layers 1–3 stay pure", () => {
  it.each([
    'import { useState } from "react";',
    'import { createRoot } from "react-dom/client";',
    'import { notFound } from "next/navigation";',
    'import { getParcels } from "@/lib/db/parcels";',
    'import { getParcels } from "./db/parcels";',
    'import { neon } from "@neondatabase/serverless";',
    'import "server-only";',
  ])("lib/decision-engine.ts rejects %s", async (source) => {
    expect(await restrictedImports("lib/decision-engine.ts", source)).toHaveLength(1);
  });

  it.each([
    'import React from "react";',
    'import { getParcels } from "../db/parcels";',
    'import { sql } from "../db";',
    'import { getParcels } from "../../lib/db/parcels";',
  ])("nested lib/config/scoring.ts rejects %s", async (source) => {
    expect(await restrictedImports("lib/config/scoring.ts", source)).toHaveLength(1);
  });

  it("allows imports between pure layers", async () => {
    const source = 'import type { Parcel } from "./types";\nimport { validateParcels } from "@/lib/validation";';
    expect(await restrictedImports("lib/portfolio.ts", source)).toEqual([]);
  });
});

describe("layer rules: lib/db/ never imports the engine or view-model", () => {
  it.each([
    'import { recommendParcel } from "@/lib/decision-engine";',
    'import { recommendParcel } from "../decision-engine";',
    'import { SCORING_CONFIG } from "@/lib/config/scoring";',
    'import { summarisePortfolio } from "../portfolio";',
    'import { applyFilters } from "@/lib/filters";',
    'import { defaultActions } from "../actions";',
    'import { formatRM } from "@/lib/format";',
    'import { projectParcels } from "../map";',
    'import { recommendParcel } from "../../lib/decision-engine";',
    'import { SCORING_CONFIG } from "../config/scoring";',
  ])("lib/db/parcels.ts rejects %s", async (source) => {
    expect(await restrictedImports("lib/db/parcels.ts", source)).toHaveLength(1);
  });

  it("allows types, validation, other lib/db modules and the driver", async () => {
    const source = [
      'import "server-only";',
      'import { neon } from "@neondatabase/serverless";',
      'import type { Parcel } from "@/lib/types";',
      'import { validateParcels } from "../validation";',
      'import { sql } from "./client";',
    ].join("\n");
    expect(await restrictedImports("lib/db/parcels.ts", source)).toEqual([]);
  });
});

describe("layer rules: components never import lib/db/", () => {
  it.each([
    'import { getParcels } from "@/lib/db/parcels";',
    'import { getParcels } from "../../lib/db/parcels";',
    'import * as db from "@/lib/db";',
  ])("components/register/parcel-table.tsx rejects %s", async (source) => {
    expect(await restrictedImports("components/register/parcel-table.tsx", source)).toHaveLength(1);
  });

  it("allows React and view-model imports", async () => {
    const source = 'import { useState } from "react";\nimport { formatRM } from "@/lib/format";';
    expect(await restrictedImports("components/register/parcel-table.tsx", source)).toEqual([]);
  });
});
