import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// §16 least privilege: the app's login role (a member of `dland_app`) can read
// parcel data and save action tracker edits, but cannot change the schema,
// change parcel data or rewrite the change log.

let db: TestDatabase;
let owner: Client;
let app: Client;

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  await owner.query(`
    INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation)
    VALUES ('P1', 'Selangor', 'Petaling', 'KPM', 4.2, 'idle')`);
  app = await db.connect(await db.createAppLogin());
});

afterAll(async () => {
  await app?.end();
  await owner?.end();
  await db?.drop();
});

/** Postgres error code 42501: insufficient_privilege (also "must be owner"). */
async function expectDenied(sql: string): Promise<void> {
  const error = await app.query(sql).then(
    () => null,
    (e: unknown) => e as { code?: string },
  );
  expect(error, `expected the app role to be refused: ${sql}`).not.toBeNull();
  expect(error?.code).toBe("42501");
}

describe("the dland_app role", () => {
  it("cannot log in itself", async () => {
    const role = await owner.query("SELECT rolcanlogin, rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = 'dland_app'");
    expect(role.rows).toEqual([{ rolcanlogin: false, rolsuper: false, rolcreaterole: false, rolcreatedb: false }]);
  });

  it("reads parcel data", async () => {
    const parcels = await app.query("SELECT id FROM parcels");
    expect(parcels.rows).toEqual([{ id: "P1" }]);
    for (const table of ["evidence", "options", "option_checks", "option_ratings", "check_evidence", "rating_evidence"]) {
      await app.query(`SELECT * FROM ${table}`);
    }
  });

  it("saves, updates and clears action tracker edits, and appends to the change log", async () => {
    await app.query(`
      INSERT INTO action_rows (parcel_id, responsible_agency, next_action, approval_status, review_trigger, version)
      VALUES ('P1', 'KPM', 'Confirm current use', 'not_started', 'New evidence recorded', 1)`);
    await app.query("UPDATE action_rows SET approval_status = 'in_consultation', version = 2 WHERE parcel_id = 'P1'");
    await app.query("INSERT INTO action_history (parcel_id, event, after) VALUES ('P1', 'update', '{\"version\":2}')");
    await app.query("DELETE FROM action_rows");
    await app.query("INSERT INTO action_history (event) VALUES ('reset')");

    expect((await app.query("SELECT event FROM action_history ORDER BY id")).rows).toEqual([
      { event: "update" },
      { event: "reset" },
    ]);
  });

  it.each([
    ["insert a parcel", "INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation) VALUES ('P2', 's', 'd', 'm', 1, 'idle')"],
    ["update a parcel", "UPDATE parcels SET area_ha = 9"],
    ["delete a parcel", "DELETE FROM parcels"],
    ["update evidence", "UPDATE evidence SET description = 'x'"],
    ["update an option", "UPDATE options SET pathway = 'retain'"],
    ["update a rating", "UPDATE option_ratings SET value = 5"],
    ["rewrite the change log", "UPDATE action_history SET event = 'reset'"],
    ["delete from the change log", "DELETE FROM action_history"],
    ["truncate the action rows", "TRUNCATE action_rows"],
    ["read the migration log", "SELECT * FROM schema_migrations"],
    ["edit the migration log", "DELETE FROM schema_migrations"],
    ["create a table", "CREATE TABLE extra (id int)"],
    ["add a column", "ALTER TABLE parcels ADD COLUMN score numeric"],
    ["drop a constraint", "ALTER TABLE action_rows DROP CONSTRAINT action_rows_approval_status_known"],
    ["drop a table", "DROP TABLE action_rows"],
    ["create an index", "CREATE INDEX extra_idx ON parcels (state)"],
  ])("cannot %s", async (_label, sql) => {
    await expectDenied(sql);
  });
});
