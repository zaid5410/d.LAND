// npm run db:seed: loads data/parcels.json into the database (ARCHITECTURE.md §9.3).
//
// 1. Refuses to run against production unless --allow-production is passed.
// 2. Validates the fixture and stops, listing every issue, if it is invalid.
// 3. Replaces all parcel data and clears saved action tracker edits in one
//    transaction, so a failure leaves the previous data untouched.
//
// Connects with DATABASE_URL_UNPOOLED (the owner role). Never prints it.

import { Client } from "pg";
import { directDatabaseUrl, loadLocalEnv } from "./lib/env";
import { assertMayModify, describeTarget, GuardError, parseScriptArgs } from "./lib/guard";
import { formatIssues, readFixture, seed, SeedValidationError, validateFixture } from "./lib/seed";

async function main(): Promise<void> {
  const options = parseScriptArgs(process.argv.slice(2), "db:seed");
  loadLocalEnv();
  const url = directDatabaseUrl();
  const target = assertMayModify(url, options, "db:seed");

  // Validate before connecting: an invalid fixture never reaches the database.
  const fixture = await readFixture();
  const { warnings } = validateFixture(fixture);
  if (warnings.length > 0) console.warn(`Warnings (the data is still valid):\n${formatIssues(warnings)}`);

  console.log(`Seeding ${describeTarget(target)}.`);
  const client = new Client({ connectionString: url, application_name: "dland-seed" });
  await client.connect();
  try {
    const summary = await seed(client, fixture);
    console.log(
      `Seeded ${summary.parcels} parcels (${summary.options} options, ${summary.evidence} evidence records); ` +
        `cleared ${summary.clearedActionRows} saved action tracker ${summary.clearedActionRows === 1 ? "edit" : "edits"}.`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  // The message only: never the connection string or environment.
  const outcome = error instanceof GuardError ? "refused" : "failed";
  console.error(`db:seed ${outcome}: ${error instanceof Error ? error.message : String(error)}`);
  if (error instanceof SeedValidationError) console.error(formatIssues(error.issues));
  process.exitCode = 1;
});
