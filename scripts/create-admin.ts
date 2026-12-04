// npm run user:create-admin -- <email> (ARCHITECTURE.md §10.6; ticket 21).
//
// Makes <email> an active administrator: promotes and activates an existing
// account (its password is kept), or creates a new one after asking for a
// name and a password. The password is read from a hidden prompt, never from
// the command line. Run it again after every `npm run db:reset`, which drops
// all accounts.
//
// Connects with DATABASE_URL_UNPOOLED (the owner role). Never prints it.

import { Client } from "pg";
import { hashPassword } from "../lib/auth/password";
import { validateSignUp } from "../lib/validation";
import { AccountScriptError, accountExists, createOrPromoteAdmin, parseEmailArg } from "./lib/accounts";
import { directDatabaseUrl, loadLocalEnv } from "./lib/env";
import { createPrompter, PromptCancelled } from "./lib/prompt";

async function main(): Promise<void> {
  const email = parseEmailArg(process.argv.slice(2), "user:create-admin");
  loadLocalEnv();
  const client = new Client({ connectionString: directDatabaseUrl(), application_name: "dland-create-admin" });
  await client.connect();
  try {
    if (await accountExists(client, email)) {
      await createOrPromoteAdmin(client, email);
      console.log(`${email} is now an active administrator. Its password is unchanged.`);
      return;
    }
    const prompter = createPrompter();
    let input;
    try {
      console.error(`There is no account for ${email} yet, so one will be created.`);
      const name = await prompter.ask("Full name: ");
      const password = await prompter.askHidden("Password (12 to 128 characters, not shown): ");
      const confirmPassword = await prompter.askHidden("Password again: ");
      input = { name, email, password, confirmPassword };
    } finally {
      prompter.close();
    }
    const result = validateSignUp(input);
    if (!result.ok) {
      // The messages never repeat the password.
      throw new AccountScriptError(`nothing was created:\n${Object.values(result.errors).map((m) => `- ${m}`).join("\n")}`);
    }
    await createOrPromoteAdmin(client, email, { name: result.data.name, passwordHash: await hashPassword(result.data.password) });
    console.log(`Created ${email} as an active administrator.`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  // The message only: never the connection string, environment or password.
  const message = error instanceof PromptCancelled ? "cancelled, nothing was changed." : error instanceof Error ? error.message : String(error);
  console.error(`user:create-admin failed: ${message}`);
  process.exitCode = 1;
});
