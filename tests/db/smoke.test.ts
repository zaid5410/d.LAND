import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadMigrations, migrate } from "../../scripts/lib/migrations";
import { directDatabaseUrl } from "../../scripts/lib/env";
import { adminUrl } from "./helpers";

// Smoke test (ticket 12): checks the database that `npm run db:migrate` just
// migrated, rather than a fresh test database. In CI that is the Postgres
// service container (§12.4). Every §9.2 table exists, and running the
// migrations a second time applies nothing and leaves the schema unchanged.
//
// It never writes data: a second migrate run on an up-to-date database only
// reads schema_migrations.

const TABLES = [
  "action_history",
  "action_rows",
  "check_evidence",
  "evidence",
  "option_checks",
  "option_ratings",
  "options",
  "parcels",
  "rating_evidence",
  "schema_migrations",
];

let client: Client;

async function schema(): Promise<unknown> {
  const columns = await client.query(`
    SELECT table_name, column_name, data_type, is_nullable, column_default
    FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`);
  const constraints = await client.query(`
    SELECT conrelid::regclass::text AS table_name, conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2`);
  const migrations = await client.query("SELECT version, file, checksum, applied_at FROM schema_migrations ORDER BY version");
  return { columns: columns.rows, constraints: constraints.rows, migrations: migrations.rows };
}

beforeAll(async () => {
  // Check the same URL this test connects to: adminUrl() refuses Neon hosts,
  // so this suite only ever runs against a disposable Postgres.
  const url = adminUrl({ DATABASE_URL_UNPOOLED: directDatabaseUrl() });
  client = new Client({ connectionString: url, application_name: "dland-test-smoke" });
  await client.connect();
});

afterAll(async () => {
  await client?.end();
});

describe("the migrated database (after npm run db:migrate)", () => {
  it("has every §9.2 table", async () => {
    const { rows } = await client.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
    );
    const tables = rows.map((row) => row.table_name);
    for (const table of TABLES) {
      expect(tables, `table ${table} is missing: run npm run db:migrate first`).toContain(table);
    }
  });

  it("is up to date, so running the migrations again changes nothing", async () => {
    const migrations = await loadMigrations();
    const before = await schema();

    const { applied } = await migrate(client, migrations);

    expect(applied).toEqual([]);
    expect(await schema()).toEqual(before);
  });
});
