"use server";

import { refresh } from "next/cache";
import { describeError } from "@/lib/auth/messages";
import { generateTemporaryPassword, hashPassword } from "@/lib/auth/password";
import { requireAdmin } from "@/lib/auth/session";
import { changeAccount, type AccountChangeResult } from "@/lib/db/user-admin";
import { ACCOUNT_CHANGE_FAILED, actionDoneMessage, refusalMessage, type AccountAction } from "@/lib/user-admin";

// Server Actions for /admin/users (ticket 22; ARCHITECTURE.md §10.6).
//
// Each action calls requireAdmin() first, outside its try/catch: a caller
// without a valid session is redirected to /login, and a signed-in
// non-admin gets the not-found response, before anything is read or
// changed. The account ID is untrusted; changeAccount() checks it and
// applies the rules (lib/user-admin.ts) again inside its transaction.

export type AccountActionResult =
  | {
      ok: true;
      message: string;
      /**
       * Only after a password reset: the temporary password, shown to the
       * administrator once, to pass on in person. It is not stored anywhere
       * except as a hash, and never logged.
       */
      temporaryPassword?: string;
    }
  | { ok: false; message: string };

async function run(action: AccountAction, userId: unknown): Promise<AccountActionResult> {
  const admin = await requireAdmin();
  let temporaryPassword: string | undefined;
  let result: AccountChangeResult;
  try {
    let hash: string | undefined;
    if (action === "reset_password") {
      temporaryPassword = generateTemporaryPassword();
      hash = await hashPassword(temporaryPassword);
    }
    result = await changeAccount(admin.id, userId, action, hash);
  } catch (error) {
    console.error(`Account change (${action}) failed: ${describeError(error)}`);
    return { ok: false, message: ACCOUNT_CHANGE_FAILED };
  }
  if (!result.ok) return { ok: false, message: refusalMessage(result.reason) };
  refresh();
  const message = actionDoneMessage(action, result.name);
  return temporaryPassword === undefined ? { ok: true, message } : { ok: true, message, temporaryPassword };
}

/** Activates a pending account, so its owner can sign in. */
export async function activateAccount(userId: unknown): Promise<AccountActionResult> {
  return run("activate", userId);
}

/** Disables an account and ends all its sessions. */
export async function disableAccount(userId: unknown): Promise<AccountActionResult> {
  return run("disable", userId);
}

/** Re-enables a disabled account. */
export async function enableAccount(userId: unknown): Promise<AccountActionResult> {
  return run("enable", userId);
}

/** Makes an active user an administrator. */
export async function makeAdmin(userId: unknown): Promise<AccountActionResult> {
  return run("make_admin", userId);
}

/** Removes an administrator's role (never the last active administrator's, nor your own). */
export async function removeAdmin(userId: unknown): Promise<AccountActionResult> {
  return run("remove_admin", userId);
}

/**
 * Resets an active account's password to a new temporary one, which is
 * returned once. Ends the account's sessions and makes the user choose a new
 * password at their next sign-in.
 */
export async function resetPassword(userId: unknown): Promise<AccountActionResult> {
  return run("reset_password", userId);
}
