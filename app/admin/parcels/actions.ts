"use server";

import { refresh } from "next/cache";
import { describeError } from "@/lib/auth/messages";
import { requireAdmin } from "@/lib/auth/session";
import { createParcel, restoreParcel, type CreateParcelOutcome, type ParcelEditOutcome } from "@/lib/db/parcel-edits";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// Server Actions for the parcel list and the Add form (ticket 39;
// ARCHITECTURE.md §10.7, D27).
//
// Each action calls requireAdmin() first, outside its try/catch: a caller
// without a valid session is redirected to /login, and a signed-in non-admin
// gets the not-found response, before anything is read or changed. Every
// argument is untrusted; lib/db/parcel-edits.ts validates it inside the
// transaction that writes. The page opens the new parcel itself after an add,
// and Restore refreshes the list.

type Failed = { ok: false; reason: "error"; message: string };

export type CreateActionResult = CreateParcelOutcome | Failed;
export type RestoreActionResult = ParcelEditOutcome | Failed;

/** Adds a parcel from the Add form: the chosen state and the facts as typed. */
export async function addParcel(input: unknown): Promise<CreateActionResult> {
  const admin = await requireAdmin();
  try {
    return await createParcel(input, admin.id);
  } catch (error) {
    console.error(`Parcel add failed: ${describeError(error)}`);
    return { ok: false, reason: "error", message: EDIT_FAILED };
  }
}

/** Restores an archived parcel, from the version the list showed. */
export async function restore(parcelId: unknown, version: unknown): Promise<RestoreActionResult> {
  const admin = await requireAdmin();
  let result: ParcelEditOutcome;
  try {
    result = await restoreParcel(parcelId, version, admin.id);
  } catch (error) {
    console.error(`Parcel restore failed: ${describeError(error)}`);
    return { ok: false, reason: "error", message: EDIT_FAILED };
  }
  if (result.ok) refresh();
  return result;
}
