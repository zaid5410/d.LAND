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
    'import { Pool } from "pg";',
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

  it.each([
    'import { useState } from "react";',
    'import { notFound } from "next/navigation";',
    'import { getParcels } from "@/lib/db/parcels";',
    'import { Pool } from "pg";',
  ])("the server-only lib/land-records/server.ts rejects %s (ticket 44)", async (source) => {
    expect(await restrictedImports("lib/land-records/server.ts", source)).toHaveLength(1);
  });

  it('lib/land-records/server.ts may import "server-only"; the pure land record files may not (ticket 44)', async () => {
    expect(await restrictedImports("lib/land-records/server.ts", 'import "server-only";')).toEqual([]);
    expect(await restrictedImports("lib/land-records/compare.ts", 'import "server-only";')).toHaveLength(1);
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
      'import { Pool } from "pg";',
      'import type { Parcel } from "@/lib/types";',
      'import { validateParcels } from "../validation";',
      'import { db } from "./client";',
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

describe("layer rules: lib/auth/ (ticket 21)", () => {
  it.each([
    'import { cookies } from "next/headers";',
    'import { cache } from "react";',
    'import { getSessionUser } from "@/lib/db/sessions";',
    'import "server-only";',
  ])("the pure lib/auth/password.ts and lib/auth/routes.ts reject %s", async (source) => {
    expect(await restrictedImports("lib/auth/password.ts", source)).toHaveLength(1);
    expect(await restrictedImports("lib/auth/routes.ts", source)).toHaveLength(1);
  });

  it("the server-only lib/auth/session.ts may use Next.js, React and lib/db/", async () => {
    const source = [
      'import "server-only";',
      'import { cookies } from "next/headers";',
      'import { cache } from "react";',
      'import { getSessionUser } from "@/lib/db/sessions";',
    ].join("\n");
    expect(await restrictedImports("lib/auth/session.ts", source)).toEqual([]);
    expect(await restrictedImports("lib/auth/accounts.ts", source)).toEqual([]);
  });

  it("the server-only auth files never import the engine or view-model", async () => {
    expect(await restrictedImports("lib/auth/session.ts", 'import { formatRM } from "@/lib/format";')).toHaveLength(1);
    expect(await restrictedImports("lib/auth/accounts.ts", 'import { recommendParcel } from "../decision-engine";')).toHaveLength(1);
  });
});
