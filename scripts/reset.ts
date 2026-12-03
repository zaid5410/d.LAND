// npm run db:reset: drop, migrate and seed (ARCHITECTURE.md §9.3).
//
// For local development (the Neon dev branch) and test databases. Refuses to
// run against production unless --allow-production is passed. The fixture is
// validated before anything is dropped.
//
// Connects with DATABASE_URL_UNPOOLED (the owner role). Never prints it.

import { Client } from "pg";
import { directDatabaseUrl, loadLocalEnv } from "./lib/env";
import { assertMayModify, describeTarget, GuardError, parseScriptArgs } from "./lib/guard";
import { loadMigrations } from "./lib/migrations";
import { resetDatabase } from "./lib/reset";
import { formatIssues, readFixture, SeedValidationError, validateFixture } from "./lib/seed";

async function main(): Promise<void> {
  const options = parseScriptArgs(process.argv.slice(2), "db:reset");
  loadLocalEnv();
  const url = directDatabaseUrl();
  const target = assertMayModify(url, options, "db:reset");

  // Check everything that can be checked before dropping anything.
  const { parcels, warnings } = validateFixture(await readFixture());
  if (warnings.length > 0) console.warn(`Warnings (the data is still valid):\n${formatIssues(warnings)}`);
  const migrations = await loadMigrations();

  console.log(`Resetting ${describeTarget(target)}.`);
  const client = new Client({ connectionString: url, application_name: "dland-reset" });
  await client.connect();
  try {
    const summary = await resetDatabase(client, migrations, parcels, (message) => console.log(message));
    console.log(
      `Reset complete: applied ${summary.migrations.length} migrations and seeded ${summary.seed.parcels} parcels ` +
        `(${summary.seed.options} options, ${summary.seed.evidence} evidence records).`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  // The message only: never the connection string or environment.
  const outcome = error instanceof GuardError ? "refused" : "failed";
  console.error(`db:reset ${outcome}: ${error instanceof Error ? error.message : String(error)}`);
  if (error instanceof SeedValidationError) console.error(formatIssues(error.issues));
  process.exitCode = 1;
});
