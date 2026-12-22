import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// §16 least privilege: the app's login role (a member of `dland_app`) can read
// parcel data and save action tracker edits, but cannot change the schema,
// change parcel data or rewrite the change log. From ticket 21 it can also
// create pending accounts, record sign-in attempts and manage sessions, and
// (ticket 22) change an account's status, role and password, but cannot
// change an email, name or ID, or delete users. From ticket 37 it can correct
// a parcel's facts and append to the parcel change log, but cannot change a
// parcel's ID, state or estimate marker, add or delete parcels, write the
// originals, or rewrite the change log. From ticket 38 it can also add, change
// and delete a parcel's evidence, options, checks, ratings and citations.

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
    for (const table of ["evidence", "options", "option_checks", "option_ratings", "check_evidence", "rating_evidence", "screening_findings", "screening_evidence"]) {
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

  it("corrects a parcel's facts, reads its original and appends to the parcel change log (ticket 37)", async () => {
    await owner.query(`INSERT INTO parcel_originals (parcel_id, data) VALUES ('P1', '{"id":"P1"}')`);
    await app.query("SELECT version FROM parcels WHERE id = 'P1' FOR UPDATE");
    await app.query(
      `UPDATE parcels SET district = 'Klang', ministry = 'KKM', area_ha = 5, utilisation = 'underutilised',
              title_status = 'Registered', annual_holding_cost_myr = 10, indicative_value_myr = 20, lat = 3.1, lng = 101.5,
              version = version + 1, updated_at = now(), updated_by = NULL
        WHERE id = 'P1'`,
    );
    expect((await app.query("SELECT data FROM parcel_originals")).rows).toEqual([{ data: { id: "P1" } }]);
    await app.query(
      `INSERT INTO change_log (entity, entity_id, event, before, after, summary)
       VALUES ('parcel', 'P1', 'update', '{"id":"P1"}', '{"id":"P1"}', 'District: Petaling → Klang')`,
    );
    expect((await app.query("SELECT event, summary FROM change_log")).rows).toEqual([
      { event: "update", summary: "District: Petaling → Klang" },
    ]);
    await owner.query("DELETE FROM change_log");
    await owner.query("DELETE FROM parcel_originals");
  });

  it("adds a parcel with the default marks, archives and restores it, and logs it (ticket 39)", async () => {
    await app.query(
      `INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation, created_by, updated_at, updated_by)
       VALUES ('P3', 's', 'd', 'm', 1, 'idle', NULL, now(), NULL)`,
    );
    expect((await app.query("SELECT synthetic, estimate_of, version FROM parcels WHERE id = 'P3'")).rows).toEqual([
      { synthetic: true, estimate_of: null, version: 0 },
    ]);
    await app.query("UPDATE parcels SET archived_at = now(), archived_by = NULL, version = version + 1 WHERE id = 'P3'");
    await app.query("UPDATE parcels SET archived_at = NULL, archived_by = NULL WHERE id = 'P3'");
    await app.query(
      `INSERT INTO change_log (entity, entity_id, event, before, after, summary)
       VALUES ('parcel', 'P3', 'create', NULL, '{"id":"P3"}', 'Added P3'),
              ('parcel', 'P3', 'archive', '{"id":"P3"}', '{"id":"P3"}', 'Archived P3'),
              ('parcel', 'P3', 'restore', '{"id":"P3"}', '{"id":"P3"}', 'Restored P3')`,
    );
    await owner.query("DELETE FROM change_log");
    await owner.query("DELETE FROM parcels WHERE id = 'P3'");
  });

  it("adds, changes and deletes a parcel's evidence, options, checks, ratings and citations (ticket 38)", async () => {
    await app.query("INSERT INTO evidence (parcel_id, id, sort_order, description, source) VALUES ('P1', 'E1', 0, 'd', 's')");
    await app.query("INSERT INTO options (parcel_id, id, sort_order, pathway, funding_status, next_action) VALUES ('P1', 'O1', 0, 'retain', 'identified', 'x')");
    await app.query("INSERT INTO option_checks (parcel_id, option_id, position, criterion, status, reason) VALUES ('P1', 'O1', 0, 'Ownership', 'pass', '')");
    await app.query("INSERT INTO option_ratings (parcel_id, option_id, dimension, value, reason) VALUES ('P1', 'O1', 'readiness', 3, '')");
    await app.query("INSERT INTO check_evidence (parcel_id, option_id, check_position, position, evidence_id) VALUES ('P1', 'O1', 0, 0, 'E1')");
    await app.query("INSERT INTO rating_evidence (parcel_id, option_id, dimension, position, evidence_id) VALUES ('P1', 'O1', 'readiness', 0, 'E1')");
    await app.query("UPDATE evidence SET description = 'changed' WHERE parcel_id = 'P1'");
    await app.query("UPDATE options SET pathway = 'repurpose' WHERE parcel_id = 'P1'");
    await app.query("UPDATE option_checks SET status = 'unknown' WHERE parcel_id = 'P1'");
    await app.query("UPDATE option_ratings SET value = 5 WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM check_evidence WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM rating_evidence WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM option_checks WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM option_ratings WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM options WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM evidence WHERE parcel_id = 'P1'");
    expect((await app.query("SELECT count(*)::int AS n FROM evidence")).rows).toEqual([{ n: 0 }]);
  });

  it("adds, changes and deletes a parcel's climate screening, and nothing more (ticket 45)", async () => {
    await app.query("INSERT INTO evidence (parcel_id, id, sort_order, description, source) VALUES ('P1', 'E1', 0, 'd', 's')");
    await app.query("INSERT INTO screening_findings (parcel_id, factor, level, reason) VALUES ('P1', 'soil', 'low', 'r')");
    await app.query("INSERT INTO screening_evidence (parcel_id, factor, position, evidence_id) VALUES ('P1', 'soil', 0, 'E1')");
    await app.query("UPDATE screening_findings SET level = NULL WHERE parcel_id = 'P1'");
    await app.query("UPDATE screening_evidence SET position = 1 WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM screening_evidence WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM screening_findings WHERE parcel_id = 'P1'");
    await app.query("DELETE FROM evidence WHERE parcel_id = 'P1'");
    await expectDenied("TRUNCATE screening_findings CASCADE");
    await expectDenied("ALTER TABLE screening_findings ADD COLUMN score integer");
  });

  it("still cannot mark evidence as not synthetic: the table's constraint refuses it (ticket 38)", async () => {
    const error = await app
      .query("INSERT INTO evidence (parcel_id, id, sort_order, description, source, synthetic) VALUES ('P1', 'E9', 0, 'd', 's', false)")
      .then(
        () => null,
        (e: unknown) => e as { code?: string },
      );
    expect(error?.code).toBe("23514");
  });

  it("creates a pending user account, records sign-ins, and starts and ends sessions (ticket 21)", async () => {
    const created = await app.query<{ id: string; role: string; status: string }>(
      `INSERT INTO users (email, name, password_hash) VALUES ('roles@example.gov.my', 'Roles Test', 'scrypt$x')
       RETURNING id, role, status`,
    );
    expect(created.rows[0]).toMatchObject({ role: "user", status: "pending" });
    const id = created.rows[0]!.id;
    await app.query("UPDATE users SET failed_logins = failed_logins + 1, locked_until = now() WHERE id = $1", [id]);
    await app.query("UPDATE users SET failed_logins = 0, locked_until = NULL, last_sign_in_at = now() WHERE id = $1", [id]);
    await app.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (sha256('t'), $1, now() + interval '1 hour')", [id]);
    expect((await app.query("SELECT count(*)::int AS n FROM sessions")).rows).toEqual([{ n: 1 }]);
    await app.query("DELETE FROM sessions WHERE user_id = $1", [id]);
    await owner.query("DELETE FROM users WHERE id = $1", [id]);
  });

  it("activates, disables and promotes accounts, resets passwords and names changes (ticket 22)", async () => {
    const created = await app.query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash) VALUES ('admin-roles@example.gov.my', 'Admin Roles', 'scrypt$x') RETURNING id`,
    );
    const id = created.rows[0]!.id;
    await app.query("UPDATE users SET status = 'active', activated_at = now(), activated_by = $1 WHERE id = $1", [id]);
    await app.query("UPDATE users SET role = 'admin' WHERE id = $1", [id]);
    await app.query("UPDATE users SET password_hash = 'scrypt$y', must_change_password = true WHERE id = $1", [id]);
    await app.query("UPDATE users SET status = 'disabled' WHERE id = $1", [id]);
    // Locking rows for a change needs UPDATE on some column, which it has.
    await app.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [id]);
    await app.query("INSERT INTO action_history (event, changed_by) VALUES ('reset', $1)", [id]);
    await owner.query("DELETE FROM action_history WHERE changed_by = $1", [id]);
    await owner.query("DELETE FROM users WHERE id = $1", [id]);
  });

  it.each([
    ["create an active account", "INSERT INTO users (email, name, password_hash, status) VALUES ('a@example.gov.my', 'A', 'scrypt$x', 'active')"],
    ["create an administrator", "INSERT INTO users (email, name, password_hash, role) VALUES ('b@example.gov.my', 'B', 'scrypt$x', 'admin')"],
    ["choose a user ID", "INSERT INTO users (id, email, name, password_hash) VALUES (gen_random_uuid(), 'c@example.gov.my', 'C', 'scrypt$x')"],
    ["change an email", "UPDATE users SET email = 'x@example.gov.my'"],
    ["change a name", "UPDATE users SET name = 'X'"],
    ["delete a user", "DELETE FROM users"],
    ["truncate users", "TRUNCATE users"],
    ["extend a session", "UPDATE sessions SET expires_at = now() + interval '1 year'"],
    ["truncate sessions", "TRUNCATE sessions"],
    ["drop the users table", "DROP TABLE users"],
    ["alter the users table", "ALTER TABLE users DROP CONSTRAINT users_role_known"],
    ["change an account's creation time", "UPDATE users SET created_at = now()"],
    ["change an account's ID", "UPDATE users SET id = gen_random_uuid()"],
    ["change who made a change", "UPDATE action_history SET changed_by = NULL"],
  ])("cannot %s (tickets 21 and 22)", async (_label, sql) => {
    await expectDenied(sql);
  });

  it.each([
    // Ticket 39: it may add a parcel, but only with the defaults for these.
    [
      "insert a parcel that is not synthetic",
      "INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation, synthetic) VALUES ('P2', 's', 'd', 'm', 1, 'idle', false)",
    ],
    [
      "insert an estimated lot",
      "INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation, estimate_of) VALUES ('P2', 's', 'd', 'm', 1, 'idle', 'kl_idle_figure')",
    ],
    [
      "insert a parcel at a chosen version",
      "INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation, version) VALUES ('P2', 's', 'd', 'm', 1, 'idle', 7)",
    ],
    ["change a parcel's state", "UPDATE parcels SET state = 'Johor'"],
    ["change a parcel's ID", "UPDATE parcels SET id = 'P9'"],
    ["mark a parcel as an estimated lot", "UPDATE parcels SET estimate_of = 'kl_idle_figure'"],
    ["mark a parcel as not synthetic", "UPDATE parcels SET synthetic = false"],
    ["write an original", "INSERT INTO parcel_originals (parcel_id, data) VALUES ('P1', '{\"id\":\"P1\"}')"],
    ["change an original", "UPDATE parcel_originals SET data = '{\"id\":\"P1\"}'"],
    ["delete an original", "DELETE FROM parcel_originals"],
    ["rewrite the parcel change log", "UPDATE change_log SET summary = 'x'"],
    ["delete from the parcel change log", "DELETE FROM change_log"],
    ["truncate the parcel change log", "TRUNCATE change_log"],
    ["delete a parcel", "DELETE FROM parcels"],
    ["truncate the evidence", "TRUNCATE evidence"],
    ["truncate the options", "TRUNCATE options CASCADE"],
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
