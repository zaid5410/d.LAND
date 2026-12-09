"use server";

import { refresh } from "next/cache";
import { describeError } from "@/lib/auth/messages";
import { requireAdmin } from "@/lib/auth/session";
import { submitLandReport, type LandReportOutcome } from "@/lib/db/land-reports";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// The land report Server Action (ticket 43; ARCHITECTURE.md §10.9, D29).
//
// It calls requireAdmin() first, outside its try/catch: a caller without a
// valid session is redirected to /login, and a signed-in non-admin gets the
// not-found response, before anything is read or changed. Every argument is
// untrusted; lib/db/land-reports.ts validates it inside the transaction that
// writes. A submitted report refreshes the page, so the form, the earlier
// reports and the version shown are the stored ones.

export type ReportActionResult =
  | LandReportOutcome
  /** The database could not be reached, or failed. Nothing was changed. */
  | { ok: false; reason: "error"; message: string };

/** Submits a land report on the parcel: the form as filled in, and the version it was loaded from. */
export async function submitLandReportAction(parcelId: unknown, input: unknown): Promise<ReportActionResult> {
  const admin = await requireAdmin();
  let result: LandReportOutcome;
  try {
    result = await submitLandReport(parcelId, input, admin.id);
  } catch (error) {
    console.error(`Land report failed: ${describeError(error)}`);
    return { ok: false, reason: "error", message: EDIT_FAILED };
  }
  if (result.ok) refresh();
  return result;
}
