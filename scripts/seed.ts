// npm run db:seed: loads data/parcels.json into the database (ARCHITECTURE.md §9.3).
//
// 1. Refuses to run against production unless --allow-production is passed.
// 2. Validates the fixture and stops, listing every issue, if it is invalid.
// 3. Refuses, changing nothing, if administrators have saved edits in the app
//    (ticket 37), unless --discard-edits is passed.
// 4. Replaces all parcel data, keeps each parcel as its original, and clears
//    saved action tracker edits (and, with --discard-edits, the change log)
//    in one transaction, so a failure leaves the previous data untouched.
//    The same transaction writes the learning figures' rows and puts the
//    editable wording back to its defaults (ticket 40).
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
    const summary = await seed(client, fixture, { discardEdits: options.discardEdits });
    console.log(
      `Seeded ${summary.parcels} parcels (${summary.options} options, ${summary.evidence} evidence records) and ` +
        `${summary.figureRows} learning figure rows; ` +
        `cleared ${summary.clearedActionRows} saved action tracker ${summary.clearedActionRows === 1 ? "edit" : "edits"}` +
        (summary.discardedEdits > 0
          ? ` and discarded ${summary.discardedEdits} saved ${summary.discardedEdits === 1 ? "change" : "changes"} made in the app.`
          : "."),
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
