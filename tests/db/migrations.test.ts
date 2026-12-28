import type { Client } from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { loadMigrations, migrate, MigrationError, type Migration } from "../../scripts/lib/migrations";
import { createEmptyDatabase, type TestDatabase } from "./helpers";

// §12.2 "Migrations": all migrations apply cleanly to an empty database, and
// running them twice changes nothing.

const TABLES = [
  "action_history",
  "action_rows",
  "change_log",
  "check_evidence",
  "document_versions",
  "documents",
  "emission_evidence",
  "evidence",
  "land_reports",
  "learning_figure_rows",
  "option_checks",
  "option_emissions",
  "option_ratings",
  "options",
  "parcel_originals",
  "parcels",
  "rating_evidence",
  "schema_migrations",
  "screening_evidence",
  "screening_findings",
  "sessions",
  "site_text",
  "users",
];

let db: TestDatabase | undefined;
const clients: Client[] = [];

async function freshDatabase(): Promise<TestDatabase> {
  db = await createEmptyDatabase();
  return db;
}

async function connect(target: TestDatabase): Promise<Client> {
  const client = await target.connect();
  clients.push(client);
  return client;
}

afterEach(async () => {
  for (const client of clients.splice(0)) await client.end();
  await db?.drop();
  db = undefined;
});

/** Everything about the schema that a migration could change. */
async function schemaSnapshot(client: Client): Promise<unknown> {
  const columns = await client.query(`
    SELECT table_name, column_name, data_type, is_nullable, column_default
    FROM information_schema.columns WHERE table_schema = 'public'
    ORDER BY table_name, column_name`);
  const constraints = await client.query(`
    SELECT conrelid::regclass::text AS table_name, conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace
    ORDER BY 1, 2`);
  const indexes = await client.query(`
    SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2`);
  const grants = await client.query(`
    SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants
    WHERE table_schema = 'public' ORDER BY 1, 2, 3`);
  return { columns: columns.rows, constraints: constraints.rows, indexes: indexes.rows, grants: grants.rows };
}

describe("migrate", () => {
  it("applies every migration to an empty database, in order", async () => {
    const client = await connect(await freshDatabase());
    const migrations = await loadMigrations();

    const result = await migrate(client, migrations);

    expect(result.applied).toEqual(migrations.map((m) => m.file));
    expect(result.applied.slice(0, 2)).toEqual(["0001_init.sql", "0002_app_role.sql"]);
    const tables = await client.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual(TABLES);
    const recorded = await client.query("SELECT version, file, checksum FROM schema_migrations ORDER BY version");
    expect(recorded.rows).toEqual(migrations.map(({ version, file, checksum }) => ({ version, file, checksum })));
  });

  it("changes nothing when run again", async () => {
    const client = await connect(await freshDatabase());
    const migrations = await loadMigrations();
    await migrate(client, migrations);
    const before = await schemaSnapshot(client);
    const log = await client.query("SELECT * FROM schema_migrations ORDER BY version");

    const again = await migrate(client, migrations);

    expect(again).toEqual({ applied: [], unknown: [] });
    expect(await schemaSnapshot(client)).toEqual(before);
    expect((await client.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(log.rows);
  });

  it("applies only the pending migrations", async () => {
    const client = await connect(await freshDatabase());
    const migrations = await loadMigrations();
    await migrate(client, migrations.slice(0, 1));

    const result = await migrate(client, migrations);

    expect(result.applied).toEqual(migrations.slice(1).map((m) => m.file));
  });

  it("lets two runs at once apply each migration exactly once", async () => {
    const target = await freshDatabase();
    const [first, second] = [await connect(target), await connect(target)];
    const migrations = await loadMigrations();

    const results = await Promise.all([migrate(first, migrations), migrate(second, migrations)]);

    expect(results.flatMap((r) => r.applied).sort()).toEqual(migrations.map((m) => m.file));
  });

  it("refuses to run when an applied migration has been edited", async () => {
    const client = await connect(await freshDatabase());
    const migrations = await loadMigrations();
    await migrate(client, migrations.slice(0, 1));
    const edited: Migration[] = [{ ...migrations[0]!, checksum: "edited" }, ...migrations.slice(1)];

    await expect(migrate(client, edited)).rejects.toThrow(/0001_init\.sql has changed since it was applied/);
    // Nothing after the edited migration was applied either.
    const recorded = await client.query("SELECT version FROM schema_migrations");
    expect(recorded.rows).toEqual([{ version: "0001" }]);
  });

  it("rolls back a failing migration completely and keeps the earlier ones", async () => {
    const client = await connect(await freshDatabase());
    const migrations = await loadMigrations();
    const broken: Migration = {
      version: "9999",
      file: "9999_broken.sql",
      sql: "CREATE TABLE half_done (id int); SELECT 1 / 0;",
      checksum: "broken",
    };

    const run = migrate(client, [...migrations, broken]);

    await expect(run).rejects.toBeInstanceOf(MigrationError);
    await expect(run).rejects.toThrow(/9999_broken\.sql failed and was rolled back: division by zero/);
    const halfDone = await client.query("SELECT to_regclass('public.half_done') AS t");
    expect(halfDone.rows[0].t).toBeNull();
    const recorded = await client.query<{ version: string }>("SELECT version FROM schema_migrations ORDER BY version");
    expect(recorded.rows.map((r) => r.version)).toEqual(migrations.map((m) => m.version));
    // The lock was released: another run can go ahead.
    expect((await migrate(client, migrations)).applied).toEqual([]);
  });

  it("reports versions in the database that this code does not have", async () => {
    const client = await connect(await freshDatabase());
    const migrations = await loadMigrations();
    await migrate(client, migrations);
    await client.query("INSERT INTO schema_migrations (version, file, checksum) VALUES ('9998', '9998_newer.sql', 'x')");
    const messages: string[] = [];

    const result = await migrate(client, migrations, (m) => messages.push(m));

    expect(result).toEqual({ applied: [], unknown: ["9998"] });
    expect(messages.join("\n")).toMatch(/9998/);
  });
});

describe("schema", () => {
  it("stores no score, band, gate or recommendation columns (D13)", async () => {
    const client = await connect(await freshDatabase());
    await migrate(client, await loadMigrations());

    const derived = await client.query(`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name ~ '(score|band|gate|recommend|outcome|suggest|weight|points|flag)'`);

    expect(derived.rows).toEqual([]);
  });
});
