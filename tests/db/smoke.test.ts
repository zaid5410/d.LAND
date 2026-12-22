import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadMigrations, migrate } from "../../scripts/lib/migrations";
import { adminUrl } from "./helpers";

// Ticket 12 smoke test: the database that `npm run db:migrate` migrated (the
// one named in DATABASE_URL_UNPOOLED, or DATABASE_URL) has every §9.2 table,
// and running the migrations a second time changes nothing.
//
// Unlike the other tests in tests/db/, this one does not make its own
// database: it checks the result of the real `db:migrate` command, which CI
// runs just before `npm run test:db` (ARCHITECTURE.md §12.4). Run
// `npm run db:migrate` first when running it locally. It only reads, except
// for the second migration run, which it first checks has nothing to apply.

// ARCHITECTURE.md §9.2.
const TABLES = [
  "action_history",
  "action_rows",
  "change_log",
  "check_evidence",
  "document_versions",
  "documents",
  "evidence",
  "land_reports",
  "option_checks",
  "option_ratings",
  "options",
  "parcel_originals",
  "parcels",
  "rating_evidence",
  "schema_migrations",
  "screening_evidence",
  "screening_findings",
  "sessions",
  "users",
];

let client: Client;

beforeAll(async () => {
  client = new Client({ connectionString: adminUrl(), application_name: "dland-test" });
  await client.connect();
});

afterAll(async () => {
  await client?.end();
});

async function tables(): Promise<string[]> {
  const result = await client.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
  );
  return result.rows.map((row) => row.table_name);
}

async function migrationLog(): Promise<unknown[]> {
  return (await client.query("SELECT version, file, checksum, applied_at FROM schema_migrations ORDER BY version")).rows;
}

describe("after npm run db:migrate", () => {
  it("has every table in ARCHITECTURE.md §9.2", async () => {
    const present = await tables();
    expect(present, "Some tables are missing: run `npm run db:migrate` before `npm run test:db`.").toEqual(
      expect.arrayContaining(TABLES),
    );
  });

  it("changes nothing when the migrations run a second time", async () => {
    const migrations = await loadMigrations();
    // Checked first, so the second run below can never apply anything to a
    // database that `db:migrate` has not fully migrated.
    const recorded = await client.query("SELECT version, file, checksum FROM schema_migrations ORDER BY version");
    expect(
      recorded.rows,
      "Not every migration is applied: run `npm run db:migrate` before `npm run test:db`.",
    ).toEqual(migrations.map(({ version, file, checksum }) => ({ version, file, checksum })));
    const tablesBefore = await tables();
    const logBefore = await migrationLog();

    const again = await migrate(client, migrations);

    expect(again).toEqual({ applied: [], unknown: [] });
    expect(await tables()).toEqual(tablesBefore);
    expect(await migrationLog()).toEqual(logBefore);
  });
});
