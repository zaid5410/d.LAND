"use server";

import { refresh } from "next/cache";
import { describeError } from "@/lib/auth/messages";
import { requireAdmin } from "@/lib/auth/session";
import {
  archiveParcel,
  revertToOriginal,
  saveParcelFacts,
  saveParcelOptions,
  undoLatestChange,
  type ParcelEditOutcome,
} from "@/lib/db/parcel-edits";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// Server Actions for editing a parcel: its facts (ticket 37), and its options,
// checks, ratings and evidence (ticket 38), and archiving it (ticket 39;
// ARCHITECTURE.md §10.7, D27).
//
// Each action calls requireAdmin() first, outside its try/catch: a caller
// without a valid session is redirected to /login, and a signed-in
// non-admin gets the not-found response, before anything is read or
// changed. Every argument is untrusted; lib/db/parcel-edits.ts validates it
// inside the transaction that writes. A change refreshes the page, so the
// form, the history and the version shown are the stored ones.

export type EditActionResult =
  | ParcelEditOutcome
  /** The database could not be reached, or failed. Nothing was changed. */
  | { ok: false; reason: "error"; message: string };

async function run(
  name: string,
  change: (userId: string) => Promise<ParcelEditOutcome>,
  { refreshPage = true } = {},
): Promise<EditActionResult> {
  const admin = await requireAdmin();
  let result: ParcelEditOutcome;
  try {
    result = await change(admin.id);
  } catch (error) {
    console.error(`Parcel edit (${name}) failed: ${describeError(error)}`);
    return { ok: false, reason: "error", message: EDIT_FAILED };
  }
  if (result.ok && refreshPage) refresh();
  return result;
}

/** Saves the Facts form: the facts as typed, and the version they were loaded from. */
export async function saveFacts(parcelId: unknown, input: unknown): Promise<EditActionResult> {
  return run("save", (userId) => saveParcelFacts(parcelId, input, userId));
}

/** Saves the Options and evidence form: the evidence and options as edited, and the version they were loaded from. */
export async function saveOptions(parcelId: unknown, input: unknown): Promise<EditActionResult> {
  return run("save options", (userId) => saveParcelOptions(parcelId, input, userId));
}

/** Undoes the parcel's latest change, if `entryId` is still the latest. */
export async function undoChange(parcelId: unknown, entryId: unknown): Promise<EditActionResult> {
  return run("undo", (userId) => undoLatestChange(parcelId, entryId, userId));
}

/** Puts the whole parcel back to its original (seeded) version. */
export async function revertParcel(parcelId: unknown, version: unknown): Promise<EditActionResult> {
  return run("revert", (userId) => revertToOriginal(parcelId, version, userId));
}

/**
 * Archives the parcel (ticket 39). The page then opens the Archived list
 * itself: an archived parcel's edit page is not found, so it is not refreshed.
 */
export async function archive(parcelId: unknown, version: unknown): Promise<EditActionResult> {
  return run("archive", (userId) => archiveParcel(parcelId, version, userId), { refreshPage: false });
}
