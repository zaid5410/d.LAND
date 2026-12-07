import { readFileSync } from "node:fs";
import path from "node:path";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Parcel } from "../../lib/types";
import { loadMigrations } from "../../scripts/lib/migrations";
import { resetDatabase } from "../../scripts/lib/reset";
import { seed, SeedError, SeedValidationError, toRows, writeParcels, type SeedRows } from "../../scripts/lib/seed";
import { createEmptyDatabase, createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 9: db:seed and db:reset against a real Postgres (ARCHITECTURE.md §9.3, §12.2).

const fixture = JSON.parse(readFileSync(path.join(process.cwd(), "data", "parcels.json"), "utf8")) as Parcel[];
const TABLES = Object.keys(toRows([])) as (keyof SeedRows)[];

/** Every row of every parcel table, as JSON, in a stable order. */
async function dump(client: Client): Promise<Record<string, unknown[]>> {
  const result: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    // Table names come from the fixed list above, never from input.
    const { rows } = await client.query<{ row: Record<string, unknown> }>(`SELECT to_jsonb(t) AS row FROM ${table} t`);
    result[table] = rows.map((r) => r.row).sort(byJson);
  }
  return result;
}

function byJson(a: unknown, b: unknown): number {
  const x = JSON.stringify(a, Object.keys(a as object).sort());
  const y = JSON.stringify(b, Object.keys(b as object).sort());
  return x < y ? -1 : x > y ? 1 : 0;
}

/** What `dump` should return after seeding `parcels`. */
function expected(parcels: readonly Parcel[]): Record<string, unknown[]> {
  const rows = toRows(parcels);
  // A freshly seeded parcel has never been edited in the app (ticket 37), nor
  // added or archived there (ticket 39).
  rows.parcels = rows.parcels.map((row) => ({
    ...row,
    version: 0,
    updated_at: null,
    updated_by: null,
    archived_at: null,
    archived_by: null,
    created_by: null,
  }));
  return Object.fromEntries(TABLES.map((table) => [table, [...rows[table]].sort(byJson)]));
}

async function saveActionEdit(client: Client, parcelId: string): Promise<void> {
  await client.query(
    `INSERT INTO action_rows (parcel_id, responsible_agency, next_action, approval_status, review_trigger, version)
     VALUES ($1, 'KPM', 'Confirm current use', 'in_consultation', 'New evidence recorded', 1)`,
    [parcelId],
  );
  await client.query(`INSERT INTO action_history (parcel_id, event, after) VALUES ($1, 'update', '{"version":1}')`, [parcelId]);
}

describe("seed", () => {
  let db: TestDatabase;
  let client: Client;

  beforeAll(async () => {
    db = await createMigratedDatabase();
    client = await db.connect();
  });

  afterAll(async () => {
    await client?.end();
    await db?.drop();
  });

  beforeEach(async () => {
    await seed(client, fixture);
  });

  it("loads parcels.json exactly: every row, nulls, array order and negative net costs", async () => {
    expect(await dump(client)).toEqual(expected(fixture));
  });

  it("never touches accounts or sessions (ticket 21)", async () => {
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO users (email, name, password_hash, status) VALUES ('keep@example.gov.my', 'K', 'scrypt$x', 'active') RETURNING id",
    );
    await client.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (sha256('k'), $1, now() + interval '1 hour')", [rows[0]!.id]);
    const before = (await client.query("SELECT * FROM users, sessions")).rows;
    await seed(client, fixture);
    expect((await client.query("SELECT * FROM users, sessions")).rows).toEqual(before);
    await client.query("DELETE FROM users");
  });

  it("gives the same result when run twice", async () => {
    const first = await dump(client);
    const summary = await seed(client, fixture);
    expect(summary).toMatchObject({ parcels: fixture.length, clearedActionRows: 0 });
    expect(await dump(client)).toEqual(first);
  });

  it("replaces parcels that are no longer in the fixture", async () => {
    await seed(client, fixture.slice(0, 3));
    expect(await dump(client)).toEqual(expected(fixture.slice(0, 3)));
    await seed(client, fixture);
    expect(await dump(client)).toEqual(expected(fixture));
  });

  it("clears saved action tracker edits and their update entries, but keeps reset entries", async () => {
    await saveActionEdit(client, fixture[0]!.id);
    await client.query("INSERT INTO action_history (event) VALUES ('reset')");

    const summary = await seed(client, fixture);

    expect(summary.clearedActionRows).toBe(1);
    expect((await client.query("SELECT * FROM action_rows")).rows).toEqual([]);
    const history = await client.query<{ event: string }>("SELECT event FROM action_history");
    expect(history.rows.map((r) => r.event)).toEqual(["reset"]);
  });

  it("rejects an invalid fixture with every issue, and leaves the previous data untouched", async () => {
    await saveActionEdit(client, fixture[0]!.id);
    const before = await dump(client);
    const broken = structuredClone(fixture) as unknown as Record<string, unknown>[];
    broken[2]!.areaHa = 0;
    (broken[5]!.evidence as Record<string, unknown>[])[0]!.synthetic = false;

    const error = await seed(client, broken).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SeedValidationError);
    expect((error as SeedValidationError).issues.map((i) => i.path)).toEqual(
      expect.arrayContaining(["parcels[2].areaHa", "parcels[5].evidence[0].synthetic"]),
    );
    expect(await dump(client)).toEqual(before);
    expect((await client.query("SELECT parcel_id FROM action_rows")).rows).toEqual([{ parcel_id: fixture[0]!.id }]);
  });

  it("rejects input that is not a parcel array, leaving the data untouched", async () => {
    const before = await dump(client);
    await expect(seed(client, { parcels: [] })).rejects.toBeInstanceOf(SeedValidationError);
    expect(await dump(client)).toEqual(before);
  });

  it("rolls everything back if the database rejects a row part-way through", async () => {
    await saveActionEdit(client, fixture[0]!.id);
    const before = await dump(client);
    // Passes the TypeScript type but breaks a database constraint, in the LAST
    // parcel, so earlier tables and parcels are written before it fails.
    const bad: Parcel = { ...fixture[11]!, district: "   " };

    const error = await writeParcels(client, [...fixture.slice(0, 11), bad]).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SeedError);
    expect((error as Error).message).toMatch(/rolled back.*parcels_district_not_blank/);
    expect(await dump(client)).toEqual(before);
    expect((await client.query("SELECT count(*)::int AS n FROM action_rows")).rows).toEqual([{ n: 1 }]);
  });
});

describe("seed on a database that was never migrated", () => {
  it("stops with a clear message", async () => {
    const db = await createEmptyDatabase();
    const client = await db.connect();
    try {
      await expect(seed(client, fixture)).rejects.toThrow(/Run npm run db:migrate first/);
    } finally {
      await client.end();
      await db.drop();
    }
  });
});

describe("reset", () => {
  let db: TestDatabase;
  let client: Client;

  beforeAll(async () => {
    db = await createEmptyDatabase();
    client = await db.connect();
  });

  afterAll(async () => {
    await client?.end();
    await db?.drop();
  });

  it("works on an empty database", async () => {
    const migrations = await loadMigrations();
    const summary = await resetDatabase(client, migrations, fixture);
    expect(summary.migrations).toEqual(migrations.map((m) => m.file));
    expect(await dump(client)).toEqual(expected(fixture));
  });

  it("drops edits, history, stray objects and changed data, then migrates and seeds again", async () => {
    await client.query("UPDATE parcels SET district = 'Changed' WHERE id = $1", [fixture[0]!.id]);
    await saveActionEdit(client, fixture[1]!.id);
    await client.query("INSERT INTO action_history (event) VALUES ('reset')");
    await client.query("CREATE TABLE leftover (id int)");

    const migrations = await loadMigrations();
    const summary = await resetDatabase(client, migrations, fixture);

    expect(summary.migrations).toEqual(migrations.map((m) => m.file));
    expect(await dump(client)).toEqual(expected(fixture));
    expect((await client.query("SELECT count(*)::int AS n FROM action_rows")).rows).toEqual([{ n: 0 }]);
    expect((await client.query("SELECT count(*)::int AS n FROM action_history")).rows).toEqual([{ n: 0 }]);
    expect((await client.query("SELECT to_regclass('leftover') AS t")).rows).toEqual([{ t: null }]);
    const recorded = await client.query<{ version: string }>("SELECT version FROM schema_migrations ORDER BY version");
    expect(recorded.rows.map((r) => r.version)).toEqual(migrations.map((m) => m.version));
  });

  it("drops every account and session too (ticket 21)", async () => {
    await resetDatabase(client, await loadMigrations(), fixture);
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO users (email, name, password_hash, status) VALUES ('reset@example.gov.my', 'R', 'scrypt$x', 'active') RETURNING id",
    );
    await client.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (sha256('t'), $1, now() + interval '1 hour')", [rows[0]!.id]);

    await resetDatabase(client, await loadMigrations(), fixture);
    expect((await client.query("SELECT (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM sessions) AS sessions")).rows).toEqual([
      { users: 0, sessions: 0 },
    ]);
  });

  it("leaves the dland_app role in place and grants it access to the new tables", async () => {
    await resetDatabase(client, await loadMigrations(), fixture);
    const app = await db.connect(await db.createAppLogin());
    try {
      const parcels = await app.query("SELECT count(*)::int AS n FROM parcels");
      expect(parcels.rows).toEqual([{ n: fixture.length }]);
      await app.query(
        `INSERT INTO action_rows (parcel_id, responsible_agency, next_action, approval_status, review_trigger, version)
         VALUES ($1, 'KPM', 'Confirm current use', 'not_started', 'New evidence recorded', 1)`,
        [fixture[0]!.id],
      );
      // Still cannot change parcel data.
      await expect(app.query("DELETE FROM parcels")).rejects.toMatchObject({ code: "42501" });
    } finally {
      await app.end();
    }
  });
});
