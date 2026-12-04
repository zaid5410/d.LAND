import "server-only";
import {
  accountRefusal,
  isAccountId,
  type Account,
  type AccountAction,
  type AccountRefusal,
  type AccountRole,
  type AccountStatus,
} from "../user-admin";
import { query, withTransaction } from "./client";

// Account administration and password changes (ARCHITECTURE.md §10.6;
// ticket 22). The app role may update only the columns these need
// (db/migrations/0005_account_admin.sql). Nothing here returns a password
// hash except getPasswordHash(), whose caller checks it and drops it.

/** Every account, for /admin/users. No password hashes. */
export async function listAccounts(): Promise<Account[]> {
  const rows = await query<{
    id: string;
    name: string;
    email: string;
    role: AccountRole;
    status: AccountStatus;
    created_at: Date;
    last_sign_in_at: Date | null;
  }>(`SELECT id, name, email, role, status, created_at, last_sign_in_at FROM users ORDER BY created_at, id`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    lastSignInAt: r.last_sign_in_at?.toISOString() ?? null,
  }));
}

export type AccountChangeResult = { ok: true; name: string } | { ok: false; reason: AccountRefusal };

/**
 * Applies one administrator action to the account `targetId` (untrusted),
 * on behalf of the administrator `actorId`. For `reset_password`,
 * `passwordHash` is the hash of the new temporary password.
 *
 * Runs in one transaction. It first locks every active administrator's row,
 * then the target's, always in that order, so two changes at once are
 * applied one after the other: two administrators cannot each remove the
 * other and leave none. The actor must be one of the locked active
 * administrators, so someone demoted or disabled a moment earlier (after
 * their page's requireAdmin() check) changes nothing. The rules (lib/user-admin.ts, accountRefusal) are
 * checked again against the locked rows, whatever the page showed.
 *
 * Disabling an account or resetting its password also ends all its sessions,
 * so the user is signed out at their next request.
 */
export async function changeAccount(
  actorId: string,
  targetId: unknown,
  action: AccountAction,
  passwordHash?: string,
): Promise<AccountChangeResult> {
  if (!isAccountId(targetId)) return { ok: false, reason: "not_found" };
  if (action === "reset_password" && !passwordHash) throw new Error("changeAccount: reset_password needs a password hash");

  return withTransaction(async (client) => {
    const admins = await client.query<{ id: string }>(
      "SELECT id FROM users WHERE role = 'admin' AND status = 'active' ORDER BY id FOR UPDATE",
    );
    if (!admins.rows.some((a) => a.id === actorId)) return { ok: false, reason: "not_admin" };
    const { rows } = await client.query<{ id: string; name: string; role: AccountRole; status: AccountStatus }>(
      "SELECT id, name, role, status FROM users WHERE id = $1 FOR UPDATE",
      [targetId],
    );
    const target = rows[0];
    if (!target) return { ok: false, reason: "not_found" };
    const refusal = accountRefusal(action, target, actorId, admins.rowCount ?? 0);
    if (refusal) return { ok: false, reason: refusal };

    switch (action) {
      case "activate":
        await client.query("UPDATE users SET status = 'active', activated_at = now(), activated_by = $2 WHERE id = $1", [
          target.id,
          actorId,
        ]);
        break;
      case "disable":
        await client.query("UPDATE users SET status = 'disabled' WHERE id = $1", [target.id]);
        await client.query("DELETE FROM sessions WHERE user_id = $1", [target.id]);
        break;
      case "enable":
        await client.query(
          `UPDATE users
              SET status = 'active', activated_at = coalesce(activated_at, now()),
                  activated_by = coalesce(activated_by, $2), failed_logins = 0, locked_until = NULL
            WHERE id = $1`,
          [target.id, actorId],
        );
        break;
      case "make_admin":
        await client.query("UPDATE users SET role = 'admin' WHERE id = $1", [target.id]);
        break;
      case "remove_admin":
        await client.query("UPDATE users SET role = 'user' WHERE id = $1", [target.id]);
        break;
      case "reset_password":
        await client.query(
          `UPDATE users
              SET password_hash = $2, must_change_password = true, failed_logins = 0, locked_until = NULL
            WHERE id = $1`,
          [target.id, passwordHash],
        );
        await client.query("DELETE FROM sessions WHERE user_id = $1", [target.id]);
        break;
    }
    return { ok: true, name: target.name };
  });
}

/** An active account's stored password hash, to check a password change against. Null if there is none. */
export async function getPasswordHash(userId: string): Promise<string | null> {
  const [row] = await query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1 AND status = 'active'", [
    userId,
  ]);
  return row?.password_hash ?? null;
}

/**
 * Stores a new password the user chose themselves, and clears
 * `must_change_password`. Only if the stored hash is still `previousHash`, so
 * a reset or another change made meanwhile is not overwritten. Returns
 * whether it was stored.
 */
export async function setOwnPassword(userId: string, previousHash: string, passwordHash: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `UPDATE users SET password_hash = $3, must_change_password = false
      WHERE id = $1 AND status = 'active' AND password_hash = $2
     RETURNING id`,
    [userId, previousHash, passwordHash],
  );
  return rows.length === 1;
}
