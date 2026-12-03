"use server";

import { refresh } from "next/cache";
import { resetActionRows, updateActionRow, type UpdateActionResult } from "@/lib/db/actions";

// Server Actions for the action tracker (ticket 18; ARCHITECTURE.md §10.4).
//
// There is no sign-in (§16, accepted risk): anyone with the link can call
// these. The input is untrusted, so updateActionRow() validates it before
// anything reaches the database, and the version check rejects stale edits.

export type SaveActionResult =
  | UpdateActionResult
  /** The database could not be reached, or failed. Nothing was saved. */
  | { ok: false; reason: "error"; errors: { form: string } };

export type ResetActionsResult = { ok: true } | { ok: false; message: string };

const SAVE_FAILED = "The edit could not be saved. Check your connection and try again.";
const RESET_FAILED = "The actions could not be reset. Check your connection and try again.";

/** Saves one edit, then refreshes the page so it shows the stored rows. */
export async function updateAction(input: unknown): Promise<SaveActionResult> {
  let result: UpdateActionResult;
  try {
    result = await updateActionRow(input);
  } catch (error) {
    console.error("updateAction failed", error);
    return { ok: false, reason: "error", errors: { form: SAVE_FAILED } };
  }
  if (result.ok) refresh();
  return result;
}

/** Deletes every saved edit, which restores all the defaults, then refreshes the page. */
export async function resetActions(): Promise<ResetActionsResult> {
  try {
    await resetActionRows();
  } catch (error) {
    console.error("resetActions failed", error);
    return { ok: false, message: RESET_FAILED };
  }
  refresh();
  return { ok: true };
}
