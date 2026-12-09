import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import { getNavCounts } from "../../lib/db/nav-counts";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 27: the sidebar's counts, against a real Postgres, connected as a
// login in `dland_app`, the app role (ARCHITECTURE.md §12.2).

let db: TestDatabase;
let owner: Client;
let parcelCount: number;

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  await seed(owner, await readFixture());
  const { rows } = await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM parcels");
  parcelCount = rows[0]!.n;
  process.env.DATABASE_URL = await db.createAppLogin();
});

afterAll(async () => {
  await closePool();
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  // users is cleared with DELETE, not TRUNCATE: parcels.updated_by and
  // change_log.changed_by refer to it (ticket 37) and are set to null.
  await owner.query("TRUNCATE sessions, action_rows, action_history, land_reports, change_log");
  await owner.query("DELETE FROM users");
});

async function addUsers(statuses: string[]): Promise<void> {
  for (const [i, status] of statuses.entries()) {
    await owner.query(`INSERT INTO users (email, name, password_hash, status, activated_at)
       VALUES ($1, $2, 'scrypt$test', $3, CASE WHEN $3 = 'pending' THEN NULL ELSE now() END)`, [
      `nav-${i}@example.test`,
      `Nav ${i}`,
      status,
    ]);
  }
}

describe("getNavCounts", () => {
  it("counts every parcel, and accounts waiting for activation, for an administrator", async () => {
    await addUsers(["pending", "pending", "active", "disabled"]);
    expect(await getNavCounts(true)).toEqual({ parcels: parcelCount, pendingAccounts: 2 });
  });

  it("gives zero pending accounts when none are waiting", async () => {
    await addUsers(["active"]);
    expect(await getNavCounts(true)).toEqual({ parcels: parcelCount, pendingAccounts: 0 });
  });

  it("never reads the pending count for anyone who is not an administrator", async () => {
    await addUsers(["pending"]);
    expect(await getNavCounts(false)).toEqual({ parcels: parcelCount, pendingAccounts: null });
  });
});
