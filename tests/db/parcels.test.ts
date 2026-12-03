import { readFileSync } from "node:fs";
import path from "node:path";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import { getParcel, getParcels, ParcelDataError } from "../../lib/db/parcels";
import type { Parcel } from "../../lib/types";
import { seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 10: loading parcels (ARCHITECTURE.md §9.5, §12.2 "Seed round trip"
// and "Unknown parcel"). The loader connects as a login in `dland_app`, the
// app role, exactly as the app does in production.

const fixture = JSON.parse(readFileSync(path.join(process.cwd(), "data", "parcels.json"), "utf8")) as Parcel[];
/** The fixture in the loader's order: by parcel ID (§9.5). */
const byId = [...fixture].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

let db: TestDatabase;
let owner: Client;

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  process.env.DATABASE_URL = await db.createAppLogin();
});

afterAll(async () => {
  await closePool();
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  await seed(owner, fixture);
});

/** Every object and array inside `value` that is not frozen, by path. */
function unfrozen(value: unknown, at = "parcels"): string[] {
  if (value === null || typeof value !== "object") return [];
  const own = Object.isFrozen(value) ? [] : [at];
  return own.concat(Object.entries(value).flatMap(([k, child]) => unfrozen(child, `${at}.${k}`)));
}

describe("getParcels", () => {
  it("returns exactly what was seeded (seed round trip)", async () => {
    expect(await getParcels()).toStrictEqual(byId);
  });

  it("keeps nulls, array order and negative net costs (the fixture really has them)", async () => {
    const parcels = await getParcels();
    const options = parcels.flatMap((p) => p.options);
    expect(options.filter((o) => o.annualNetCostMyr !== null && o.annualNetCostMyr < 0).length).toBeGreaterThan(0);
    expect(options.filter((o) => o.annualNetCostMyr === null).length).toBeGreaterThan(0);
    expect(parcels.filter((p) => p.location === null).length).toBeGreaterThan(0);
    expect(options.some((o) => Object.values(o.ratings).some((r) => r.value === null))).toBe(true);
    for (const parcel of parcels) {
      const source = fixture.find((p) => p.id === parcel.id)!;
      expect(parcel.evidence.map((e) => e.id)).toEqual(source.evidence.map((e) => e.id));
      expect(parcel.options.map((o) => o.id)).toEqual(source.options.map((o) => o.id));
    }
  });

  it("orders parcels by ID, whatever order they were seeded in", async () => {
    await seed(owner, [...fixture].reverse());
    const ids = (await getParcels()).map((p) => p.id);
    expect(ids).toEqual(byId.map((p) => p.id));
  });

  it("deep-freezes the result", async () => {
    const parcels = await getParcels();
    expect(unfrozen(parcels)).toEqual([]);
    expect(() => {
      (parcels[0]!.options[0]!.ratings.publicNeed as { value: number | null }).value = 5;
    }).toThrow(TypeError);
  });

  it("returns an empty list when there are no parcels", async () => {
    await seed(owner, []);
    expect(await getParcels()).toEqual([]);
  });

  it("throws with every issue listed when the stored data fails validation", async () => {
    // Valid for the database's constraints, invalid for validateParcels():
    // a rating row is missing from two options.
    const [first, second] = fixture.find((p) => p.id === "DL-SEL-001")!.options;
    await owner.query(
      `DELETE FROM option_ratings WHERE parcel_id = 'DL-SEL-001' AND dimension = 'readiness' AND option_id = ANY($1)`,
      [[first!.id, second!.id]],
    );

    const error = await getParcels().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ParcelDataError);
    const issues = (error as ParcelDataError).issues.filter((issue) => issue.severity === "error");
    expect(issues).toHaveLength(2);
    for (const issue of issues) {
      expect(issue.path).toMatch(/^parcels\[\d+\]\.options\[\d\]\.ratings/);
      expect((error as Error).message).toContain(issue.path);
    }
    await expect(getParcel("DL-SEL-001")).rejects.toBeInstanceOf(ParcelDataError);
  });
});

describe("getParcel", () => {
  it("returns one parcel, equal to its fixture entry and frozen", async () => {
    const parcel = await getParcel("DL-WPK-002");
    expect(parcel).toStrictEqual(fixture.find((p) => p.id === "DL-WPK-002"));
    expect(unfrozen(parcel)).toEqual([]);
  });

  it.each(fixture.map((p) => p.id))("round-trips %s on its own", async (id) => {
    expect(await getParcel(id)).toStrictEqual(fixture.find((p) => p.id === id));
  });

  it("returns null for an unknown parcel", async () => {
    expect(await getParcel("DL-XXX-999")).toBeNull();
  });

  it("treats the ID as data, never as SQL", async () => {
    expect(await getParcel("DL-SEL-001' OR '1'='1")).toBeNull();
    expect(await getParcel("")).toBeNull();
    // Postgres rejects NUL in text parameters; such an ID cannot exist, so it is not queried.
    expect(await getParcel("DL-SEL-001\u0000")).toBeNull();
    expect(await getParcel("DL-SEL-001".repeat(100))).toBeNull();
  });
});
