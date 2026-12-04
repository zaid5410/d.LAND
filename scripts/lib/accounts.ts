import type { ClientBase } from "pg";
import { isEmailAddress, normaliseEmail } from "../../lib/validation";

// Account administration from the command line (ARCHITECTURE.md §10.6;
// ticket 21): `npm run user:create-admin` and `npm run user:activate`. Both
// connect as the owner role, because the app role cannot activate accounts or
// change roles (db/migrations/0003_accounts.sql). Until ticket 22 ships these
// are the only way to activate an account.

export class AccountScriptError extends Error {
  override name = "AccountScriptError";
}

/** Reads the one argument both scripts take: an email address. */
export function parseEmailArg(args: readonly string[], script: string): string {
  if (args.length !== 1 || args[0]!.startsWith("-")) {
    throw new AccountScriptError(`give one email address, and nothing else: npm run ${script} -- name@example.gov.my`);
  }
  const email = normaliseEmail(args[0]!);
  if (!isEmailAddress(email)) {
    throw new AccountScriptError("that is not an email address. Expected something like name@example.gov.my.");
  }
  return email;
}

/** Whether an account exists for this (normalised) email. */
export async function accountExists(client: ClientBase, email: string): Promise<boolean> {
  const { rowCount } = await client.query("SELECT 1 FROM users WHERE email = $1", [email]);
  return (rowCount ?? 0) > 0;
}

/**
 * Makes `email` an active administrator. An existing account (pending,
 * active or disabled) is promoted and activated, keeping its password; any
 * lock is cleared. Otherwise a new account is created from `create`, which
 * the caller has validated (validateSignUp) and hashed.
 */
export async function createOrPromoteAdmin(
  client: ClientBase,
  email: string,
  create?: { name: string; passwordHash: string },
): Promise<"created" | "promoted"> {
  const promoted = await client.query(
    `UPDATE users
        SET role = 'admin', status = 'active', activated_at = coalesce(activated_at, now()),
            failed_logins = 0, locked_until = NULL
      WHERE email = $1`,
    [email],
  );
  if ((promoted.rowCount ?? 0) > 0) return "promoted";
  if (!create) throw new AccountScriptError(`there is no account for ${email}, and no name and password were given to create one.`);
  await client.query(
    `INSERT INTO users (email, name, password_hash, role, status, activated_at)
     VALUES ($1, $2, $3, 'admin', 'active', now())`,
    [email, create.name, create.passwordHash],
  );
  return "created";
}

export type ActivateOutcome = "activated" | "already_active" | "disabled" | "not_found";

/**
 * Activates a pending account. An active account is left as it is; a disabled
 * one is not re-enabled here (that is an admin decision, ticket 22).
 */
export async function activateAccount(client: ClientBase, email: string): Promise<ActivateOutcome> {
  const { rows } = await client.query<{ status: string }>(
    `WITH target AS (SELECT id, status FROM users WHERE email = $1 FOR UPDATE),
          changed AS (
            UPDATE users SET status = 'active', activated_at = now()
             WHERE id IN (SELECT id FROM target WHERE status = 'pending')
          )
     SELECT status FROM target`,
    [email],
  );
  const status = rows[0]?.status;
  if (status === undefined) return "not_found";
  if (status === "pending") return "activated";
  if (status === "active") return "already_active";
  return "disabled";
}
