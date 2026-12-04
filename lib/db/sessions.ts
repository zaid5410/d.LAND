import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { query } from "./client";
import type { UserRole } from "./users";

// Sign-in sessions (ARCHITECTURE.md §10.6; ticket 21).
//
// A session token is 32 random bytes, sent to the browser in the
// `dland_session` cookie. The database stores only the token's SHA-256 hash,
// so a copy of the database cannot be used to sign in. A session is valid for
// 12 hours from sign-in, and only while its user is `active`.

/** The signed-in user, as pages and Server Actions see it. No email, no password hash. */
export interface SessionUser {
  id: string;
  name: string;
  role: UserRole;
  /** Set by an administrator's password reset: the user must choose a new password before anything else (ticket 22). */
  mustChangePassword: boolean;
}

const TOKEN_BYTES = 32;
/** 32 bytes in base64url, without padding. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

/** Whether `value` has the shape of a session token, so it is worth a query. */
export function isSessionToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

/**
 * Starts a session for `userId` and returns its token, for the cookie. Also
 * clears out every expired session, so the table does not grow.
 */
export async function createSession(userId: string, ttlMs: number): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  await query("DELETE FROM sessions WHERE expires_at <= now()");
  const [row] = await query<{ expires_at: Date }>(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3))
     RETURNING expires_at`,
    [hashToken(token), userId, ttlMs / 1000],
  );
  return { token, expiresAt: row!.expires_at };
}

/**
 * The user a session token belongs to, or null if the token is unknown,
 * expired, or belongs to an account that is not active.
 */
export async function getSessionUser(token: unknown): Promise<SessionUser | null> {
  if (!isSessionToken(token)) return null;
  const [row] = await query<{ id: string; name: string; role: UserRole; must_change_password: boolean }>(
    `SELECT u.id, u.name, u.role, u.must_change_password
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'active'`,
    [hashToken(token)],
  );
  return row ? { id: row.id, name: row.name, role: row.role, mustChangePassword: row.must_change_password } : null;
}

/** Ends a session (sign-out). Unknown tokens are ignored. */
export async function deleteSession(token: unknown): Promise<void> {
  if (!isSessionToken(token)) return;
  await query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}

/**
 * Ends every session of `userId`, except the one whose token is `keepToken`
 * (the current one, after a password change). Returns how many were ended.
 */
export async function deleteUserSessions(userId: string, keepToken?: unknown): Promise<number> {
  const keep = isSessionToken(keepToken) ? hashToken(keepToken) : null;
  const result = await query<{ token_hash: Buffer }>(
    "DELETE FROM sessions WHERE user_id = $1 AND ($2::bytea IS NULL OR token_hash <> $2) RETURNING token_hash",
    [userId, keep],
  );
  return result.length;
}
