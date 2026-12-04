import "server-only";
import { query } from "./client";

// User accounts (ARCHITECTURE.md §9.2, §10.6; ticket 21).
//
// The app role may insert only a name, email and password hash (so every
// new account is a pending `user`), and may update only the sign-in counters
// (db/migrations/0003_accounts.sql). Nothing here returns a password hash
// except findUserForSignIn(), whose caller checks it and drops it.

export type UserRole = "user" | "admin";
export type UserStatus = "pending" | "active" | "disabled";

/** Wrong passwords in a row before an account is locked (§10.6). */
export const MAX_FAILED_LOGINS = 5;
/** How long a lock lasts (§10.6). */
export const LOCK_MINUTES = 15;

/** What sign-in needs to know about an account. */
export interface SignInRecord {
  id: string;
  passwordHash: string;
  status: UserStatus;
  /** Whether the account is locked now, by the database's clock. */
  locked: boolean;
}

/** Looks up an account by its (already normalised) email. Null if there is none. */
export async function findUserForSignIn(email: string): Promise<SignInRecord | null> {
  if (email.length === 0 || email.length > 254 || email.includes("\u0000")) return null;
  const [row] = await query<{ id: string; password_hash: string; status: UserStatus; locked: boolean }>(
    `SELECT id, password_hash, status, coalesce(locked_until > now(), false) AS locked
       FROM users WHERE email = $1`,
    [email],
  );
  return row ? { id: row.id, passwordHash: row.password_hash, status: row.status, locked: row.locked } : null;
}

export type CreateUserResult = { ok: true; id: string } | { ok: false; reason: "email_taken" };

/**
 * Creates a pending `user` account. The input must already have passed
 * validateSignUp(), and `passwordHash` must come from hashPassword().
 */
export async function createUser(input: { name: string; email: string; passwordHash: string }): Promise<CreateUserResult> {
  const [row] = await query<{ id: string }>(
    `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [input.name, input.email, input.passwordHash],
  );
  return row ? { ok: true, id: row.id } : { ok: false, reason: "email_taken" };
}

/**
 * Records a wrong password. The fifth in a row locks the account for 15
 * minutes and starts the count again. One statement, so attempts made at the
 * same time are all counted. Does nothing while the account is locked.
 */
export async function recordFailedSignIn(userId: string): Promise<void> {
  await query(
    `UPDATE users
        SET failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
            locked_until  = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE NULL END
      WHERE id = $1 AND (locked_until IS NULL OR locked_until <= now())`,
    [userId, MAX_FAILED_LOGINS, LOCK_MINUTES],
  );
}

/** Records a successful sign-in: clears the failure count and any expired lock. */
export async function recordSuccessfulSignIn(userId: string): Promise<void> {
  await query(`UPDATE users SET failed_logins = 0, locked_until = NULL, last_sign_in_at = now() WHERE id = $1`, [userId]);
}
