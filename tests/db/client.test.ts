import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getPool, query, withTransaction } from "../../lib/db/client";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 10: the app's connection pool and transactions (lib/db/client.ts),
// as a login in `dland_app`.

let db: TestDatabase;
let owner: Client;

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  await seed(owner, await readFixture());
  process.env.DATABASE_URL = await db.createAppLogin();
});

afterAll(async () => {
  await closePool();
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  await owner.query("TRUNCATE action_rows, action_history");
});

const INSERT_ROW = `INSERT INTO action_rows
  (parcel_id, responsible_agency, next_action, approval_status, review_trigger, version)
  VALUES ('DL-SEL-001', 'KPM', 'Confirm current use', 'not_started', 'Site visit', 1)`;

async function savedRows(): Promise<number> {
  const { rows } = await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM action_rows");
  return rows[0]!.n;
}

describe("withTransaction", () => {
  it("commits when the work returns", async () => {
    const result = await withTransaction(async (client) => {
      await client.query(INSERT_ROW);
      return "done";
    });
    expect(result).toBe("done");
    expect(await savedRows()).toBe(1);
  });

  it("rolls back every write and rethrows when the work throws", async () => {
    const failure = new Error("the work failed");
    await expect(
      withTransaction(async (client) => {
        await client.query(INSERT_ROW);
        await client.query(`INSERT INTO action_history (event) VALUES ('reset')`);
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(await savedRows()).toBe(0);
    expect((await owner.query("SELECT 1 FROM action_history")).rowCount).toBe(0);
  });

  it("discards a connection that cannot roll back, rethrows the original error, and keeps working", async () => {
    const pool = getPool();
    const error = await withTransaction(async (client) => {
      await client.query(INSERT_ROW);
      // The server ends this connection, so the query fails and ROLLBACK cannot run.
      await client.query("SELECT pg_terminate_backend(pg_backend_pid())");
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toMatch(/rollback/i);
    // The broken connection was removed from the pool rather than reused.
    expect(pool.totalCount).toBe(pool.idleCount);
    expect(await savedRows()).toBe(0);
    // The next query gets a working connection.
    expect(await query<{ one: number }>("SELECT 1 AS one")).toEqual([{ one: 1 }]);
  });

  it("runs read-only snapshots that refuse writes", async () => {
    await expect(
      withTransaction((client) => client.query(INSERT_ROW), "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"),
    ).rejects.toThrow(/read-only transaction/);
    expect(await savedRows()).toBe(0);
  });
});

describe("the pool", () => {
  it("is shared, and closePool() lets the next query open a new one", async () => {
    expect(getPool()).toBe(getPool());
    const before = getPool();
    await closePool();
    expect(await query<{ one: number }>("SELECT 1 AS one")).toEqual([{ one: 1 }]);
    expect(getPool()).not.toBe(before);
  });

  it("connects as the app role, which cannot change the schema", async () => {
    const [row] = await query<{ member: boolean }>("SELECT pg_has_role(current_user, 'dland_app', 'MEMBER') AS member");
    expect(row?.member).toBe(true);
    await expect(query("CREATE TABLE should_not_exist (id int)")).rejects.toThrow(/permission denied/);
  });
});
