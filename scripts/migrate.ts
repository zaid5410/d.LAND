// npm run db:migrate: applies pending migrations from db/migrations/ (ARCHITECTURE.md §9.3).
//
// Connects with DATABASE_URL_UNPOOLED, the owner role's direct connection.
// Run on every Vercel build (ticket 11) and in CI (ticket 12); safe to run
// any number of times.

import { Client } from "pg";
import { directDatabaseUrl, loadLocalEnv } from "./lib/env";
import { loadMigrations, migrate } from "./lib/migrations";

async function main(): Promise<void> {
  loadLocalEnv();
  const migrations = await loadMigrations();
  const client = new Client({ connectionString: directDatabaseUrl(), application_name: "dland-migrate" });
  await client.connect();
  try {
    const { applied } = await migrate(client, migrations, (message) => console.log(message));
    console.log(
      applied.length === 0
        ? `Database is up to date (${migrations.length} migrations).`
        : `Applied ${applied.length} of ${migrations.length} migrations.`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  // The message only: never the connection string or environment.
  console.error(`db:migrate failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
