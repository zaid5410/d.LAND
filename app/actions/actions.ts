"use server";

import { refresh } from "next/cache";
import { RESET_FAILED, SAVE_FAILED } from "@/lib/action-tracker";
import { requireUser } from "@/lib/auth/session";
import { resetActionRows, updateActionRow, type UpdateActionResult } from "@/lib/db/actions";

// Server Actions for the action tracker (ticket 18; ARCHITECTURE.md §10.4).
//
// Each action calls requireUser() first, outside its try/catch, so a caller
// without a valid session (signed out, a stale cookie, or an account that is
// not active) is redirected to /login and nothing is read or saved (§10.6).
// The input is untrusted, so updateActionRow() validates it before anything
// reaches the database, and the version check rejects stale edits. Each
// change is recorded in the change log with the signed-in user (ticket 22).

export type SaveActionResult =
  | UpdateActionResult
  /** The database could not be reached, or failed. Nothing was saved. */
  | { ok: false; reason: "error"; errors: { form: string } };

export type ResetActionsResult = { ok: true } | { ok: false; message: string };

/** Saves one edit, then refreshes the page so it shows the stored rows. */
export async function updateAction(input: unknown): Promise<SaveActionResult> {
  const user = await requireUser();
  let result: UpdateActionResult;
  try {
    result = await updateActionRow(input, user.id);
  } catch (error) {
    console.error("updateAction failed", error);
    return { ok: false, reason: "error", errors: { form: SAVE_FAILED } };
  }
  if (result.ok) refresh();
  return result;
}

/** Deletes every saved edit, which restores all the defaults, then refreshes the page. */
export async function resetActions(): Promise<ResetActionsResult> {
  const user = await requireUser();
  try {
    await resetActionRows(user.id);
  } catch (error) {
    console.error("resetActions failed", error);
    return { ok: false, message: RESET_FAILED };
  }
  refresh();
  return { ok: true };
}
