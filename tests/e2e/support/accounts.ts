import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { hashPassword } from "../../../lib/auth/password";
import { directDatabaseUrl, loadLocalEnv } from "../../../scripts/lib/env";

// Test accounts for the browser tests (ticket 21). Created directly in the test
// database with the owner role (DATABASE_URL_UNPOOLED, as db:seed uses), because
// the app itself can only create pending accounts. Every test account uses the
// reserved `example.test` domain; none is a real person.

export const STORAGE = {
  user: "playwright/.auth/user.json",
  admin: "playwright/.auth/admin.json",
} as const;

export interface TestAccount {
  email: string;
  name: string;
  password: string;
}

/** A new random password, so no test password is ever written down. */
export function newPassword(): string {
  return `pw-${randomBytes(12).toString("base64url")}`;
}

/** Runs `work` with an owner connection to the test database. */
export async function withOwner<T>(work: (client: Client) => Promise<T>): Promise<T> {
  loadLocalEnv();
  const client = new Client({ connectionString: directDatabaseUrl(), application_name: "dland-e2e" });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/**
 * Creates the account, or resets an existing one with the same email: new
 * password, the given status and role, no lock, and no sessions.
 */
export async function upsertAccount(
  account: TestAccount,
  options: { status?: "pending" | "active" | "disabled"; role?: "user" | "admin" } = {},
): Promise<void> {
  const status = options.status ?? "active";
  const role = options.role ?? "user";
  const hash = await hashPassword(account.password);
  await withOwner(async (client) => {
    await client.query(
      `INSERT INTO users (email, name, password_hash, status, role, activated_at)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $4 = 'active' THEN now() END)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, status = EXCLUDED.status,
             role = EXCLUDED.role, activated_at = EXCLUDED.activated_at, failed_logins = 0, locked_until = NULL`,
      [account.email, account.name, hash, status, role],
    );
    await client.query("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)", [account.email]);
  });
}

/** A new account with a unique email, for one test. */
export function uniqueAccount(label: string): TestAccount {
  const id = randomBytes(5).toString("hex");
  return { email: `e2e-${label}-${id}@example.test`, name: `E2E ${label} ${id}`, password: newPassword() };
}

/** Deletes test accounts (and, by cascade, their sessions). */
export async function deleteAccounts(emails: readonly string[]): Promise<void> {
  if (emails.length === 0) return;
  await withOwner((client) => client.query("DELETE FROM users WHERE email = ANY($1::text[])", [emails]));
}
