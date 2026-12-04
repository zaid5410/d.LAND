// npm run user:activate -- <email> (ARCHITECTURE.md §10.6; ticket 21).
//
// Activates a pending account, so it can sign in. Administrators usually do
// this at /admin/users (ticket 22); this script is kept for the command line.
//
// Connects with DATABASE_URL_UNPOOLED (the owner role). Never prints it.

import { Client } from "pg";
import { activateAccount, parseEmailArg } from "./lib/accounts";
import { directDatabaseUrl, loadLocalEnv } from "./lib/env";

const MESSAGES = {
  activated: (email: string) => `${email} is now active and can sign in.`,
  already_active: (email: string) => `${email} is already active. Nothing was changed.`,
  disabled: (email: string) => `${email} is disabled, and was left disabled.`,
  not_found: (email: string) => `there is no account for ${email}.`,
} as const;

async function main(): Promise<void> {
  const email = parseEmailArg(process.argv.slice(2), "user:activate");
  loadLocalEnv();
  const client = new Client({ connectionString: directDatabaseUrl(), application_name: "dland-activate-user" });
  await client.connect();
  try {
    const outcome = await activateAccount(client, email);
    if (outcome === "activated" || outcome === "already_active") console.log(MESSAGES[outcome](email));
    else {
      console.error(`user:activate failed: ${MESSAGES[outcome](email)}`);
      process.exitCode = 1;
    }
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(`user:activate failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
