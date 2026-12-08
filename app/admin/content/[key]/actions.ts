"use server";

import { refresh } from "next/cache";
import { describeError } from "@/lib/auth/messages";
import { requireAdmin } from "@/lib/auth/session";
import { saveFigure, saveSiteText, undoFigure, undoSiteText, type ContentEditOutcome } from "@/lib/db/content-edits";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// Server Actions for editing a text or a learning figure (ticket 40;
// ARCHITECTURE.md §10.8, D28).
//
// Each action calls requireAdmin() first, outside its try/catch: a caller
// without a valid session is redirected to /login, and a signed-in non-admin
// gets the not-found response, before anything is read or changed. Every
// argument is untrusted; lib/db/content-edits.ts checks it inside the
// transaction that writes, with the same wording and figure checks the form
// runs. A change refreshes the page, so the value, the history and the
// version shown are the stored ones.

export type ContentActionResult =
  | ContentEditOutcome
  /** The database could not be reached, or failed. Nothing was changed. */
  | { ok: false; reason: "error"; message: string };

async function run(name: string, change: (userId: string) => Promise<ContentEditOutcome>): Promise<ContentActionResult> {
  const admin = await requireAdmin();
  let result: ContentEditOutcome;
  try {
    result = await change(admin.id);
  } catch (error) {
    console.error(`Content edit (${name}) failed: ${describeError(error)}`);
    return { ok: false, reason: "error", message: EDIT_FAILED };
  }
  if (result.ok) refresh();
  return result;
}

/** Saves a text: the text as typed, and the version it was loaded from. */
export async function saveText(key: unknown, text: unknown, version: unknown): Promise<ContentActionResult> {
  return run("save text", (userId) => saveSiteText(key, text, version, userId));
}

/** Undoes a text's latest change, if `entryId` is still the latest. */
export async function undoText(key: unknown, entryId: unknown): Promise<ContentActionResult> {
  return run("undo text", (userId) => undoSiteText(key, entryId, userId));
}

/** Saves a figure: each row's area as typed, and the figure's version it was loaded from. */
export async function saveFigureRows(figure: unknown, input: unknown, version: unknown): Promise<ContentActionResult> {
  return run("save figure", (userId) => saveFigure(figure, input, version, userId));
}

/** Undoes a figure's latest change, if `entryId` is still the latest. */
export async function undoFigureChange(figure: unknown, entryId: unknown): Promise<ContentActionResult> {
  return run("undo figure", (userId) => undoFigure(figure, entryId, userId));
}
