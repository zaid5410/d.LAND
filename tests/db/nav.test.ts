import { readFileSync } from "node:fs";
import path from "node:path";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import { getNavCounts } from "../../lib/db/nav";
import type { Parcel } from "../../lib/types";
import { seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 27: the counts beside "Land register" and "Accounts" in the side
// navigation. Read as a login in `dland_app`, the app role, as in production.

const fixture = JSON.parse(readFileSync(path.join(process.cwd(), "data", "parcels.json"), "utf8")) as Parcel[];

let db: TestDatabase;
let owner: Client;

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  await seed(owner, fixture);
  await owner.query(
    `INSERT INTO users (email, name, password_hash, status) VALUES
       ('a@example.test', 'Pending A', 'scrypt$x', 'pending'),
       ('b@example.test', 'Pending B', 'scrypt$x', 'pending'),
       ('c@example.test', 'Active C', 'scrypt$x', 'active'),
       ('d@example.test', 'Disabled D', 'scrypt$x', 'disabled')`,
  );
  process.env.DATABASE_URL = await db.createAppLogin();
});

afterAll(async () => {
  await closePool();
  await owner?.end();
  await db?.drop();
});

describe("getNavCounts", () => {
  it("counts every parcel and the accounts waiting for activation, for an administrator", async () => {
    expect(await getNavCounts(true)).toEqual({ parcels: fixture.length, pendingAccounts: 2 });
  });

  it("does not read the accounts for anyone else", async () => {
    expect(await getNavCounts(false)).toEqual({ parcels: fixture.length, pendingAccounts: null });
  });
});
