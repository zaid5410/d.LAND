import { buildDefaultAction, mergeActions } from "./actions";
import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { recommendParcel } from "./decision-engine";
import { formatDate, formatTimestamp } from "./format";
import { OUTCOME_LABELS } from "./overview";
import type { ActionRow, ApprovalStatus, Parcel } from "./types";
import { APPROVAL_STATUS_LABELS, validateActionEdit, type ActionEdit, type ActionEditErrors } from "./validation";

// Data for the action tracker screen (ticket 18; ARCHITECTURE.md §10.4).
// Pure: the page loads the parcels and the saved rows and passes them in.

export { APPROVAL_STATUS_LABELS };

// Shown when a save or reset fails before it reaches the database, or in it.
// Shared by the Server Actions and the client fallbacks.
export const SAVE_FAILED = "The edit could not be saved. Check your connection and try again.";
export const RESET_FAILED = "The actions could not be reset. Check your connection and try again.";

/** One row of the action table, ready to show. */
export interface TrackerRow {
  /** The row as stored or as computed by default; edits are sent from this. */
  action: ActionRow;
  /** The parcel's outcome from the engine: "Repurpose", "Further review", … */
  pathway: string;
  /** True once someone has saved an edit to this row (version 1 or more). */
  edited: boolean;
  /** "Last changed by Aisha Rahman, 4 Dec 2026", for an edited row; null for a default row (ticket 22). */
  lastChange: string | null;
}

/** Who last changed a saved row, and when, as read from the change log (lib/db/actions.ts). */
export interface LastChange {
  parcelId: string;
  /** The editor's name, or null if it was not recorded. */
  changedBy: string | null;
  /** ISO timestamp. */
  changedAt: string;
}

/**
 * "Last changed by Aisha Rahman, 4 Dec 2026" (the date in Malaysian time), or
 * "Last changed 4 Dec 2026, editor not recorded" for an edit saved before
 * names were recorded or by an account that no longer exists.
 */
export function lastChangeLabel(change: Pick<LastChange, "changedBy" | "changedAt">): string {
  const date = formatTimestamp(change.changedAt);
  return change.changedBy === null ? `Last changed ${date}, editor not recorded` : `Last changed by ${change.changedBy}, ${date}`;
}

/**
 * The rows the tracker shows: `mergeActions(buildDefaultActions(parcels), saved)`,
 * with each parcel's pathway, and for edited rows who last changed them
 * (`changes`). The engine runs once per parcel, and its result serves both
 * the default row and the pathway.
 */
export function buildTrackerRows(
  parcels: readonly Parcel[],
  saved: readonly ActionRow[],
  changes: readonly LastChange[] = [],
  config: ScoringConfig = SCORING_CONFIG,
): TrackerRow[] {
  const byParcel = new Map(changes.map((c) => [c.parcelId, c]));
  const recs = parcels.map((p) => recommendParcel(p, config));
  const defaults = parcels.map((p, i) => buildDefaultAction(p, recs[i]!));
  const pathways = new Map(parcels.map((p, i) => [p.id, OUTCOME_LABELS[recs[i]!.outcome]]));
  return mergeActions(defaults, saved).map((action) => {
    const edited = action.version > 0;
    const change = edited ? byParcel.get(action.parcelId) : undefined;
    return { action, pathway: pathways.get(action.parcelId)!, edited, lastChange: change ? lastChangeLabel(change) : null };
  });
}

/** "Not started", "In consultation", "Pending approval" or "On hold". */
export function statusLabel(status: ApprovalStatus): string {
  return APPROVAL_STATUS_LABELS[status];
}

/** The due date as shown in the table: "15 Jan 2027", or "Not recorded". */
export function dueLabel(dueDate: string | null): string {
  return formatDate(dueDate);
}

/** The editor's fields. Every value is a string, as the form holds it. */
export interface ActionDraft {
  responsibleAgency: string;
  nextAction: string;
  approvalStatus: string;
  /** `YYYY-MM-DD`, or "" for no due date. */
  dueDate: string;
  reviewTrigger: string;
}

/** The editor's starting values for a row. */
export function draftFrom(row: ActionRow): ActionDraft {
  return {
    responsibleAgency: row.responsibleAgency,
    nextAction: row.nextAction,
    approvalStatus: row.approvalStatus,
    dueDate: row.dueDate ?? "",
    reviewTrigger: row.reviewTrigger,
  };
}

/** The edit sent to the server: the draft, the parcel, and the version it was edited from. */
export function editFrom(row: ActionRow, draft: ActionDraft): Record<keyof ActionEdit, unknown> {
  return { parcelId: row.parcelId, ...draft, version: row.version };
}

/**
 * Checks a draft in the browser with the same validator the server uses, so
 * field errors show without a round trip. The server checks again before it
 * saves anything. On success, returns the row to show while the save runs.
 */
export function checkDraft(
  row: ActionRow,
  draft: ActionDraft,
): { ok: true; edit: ActionEdit; optimistic: ActionRow } | { ok: false; errors: ActionEditErrors } {
  const result = validateActionEdit(editFrom(row, draft), [row.parcelId]);
  if (!result.ok) return result;
  const edit = result.data;
  return {
    ok: true,
    edit,
    optimistic: {
      ...row,
      responsibleAgency: edit.responsibleAgency,
      nextAction: edit.nextAction,
      approvalStatus: edit.approvalStatus,
      dueDate: edit.dueDate,
      reviewTrigger: edit.reviewTrigger,
    },
  };
}

/** "12 parcels · 1 edited", for the notice under the header. */
export function editedSummary(rows: readonly TrackerRow[]): string {
  const edited = rows.filter((r) => r.edited).length;
  const parcels = `${rows.length} ${rows.length === 1 ? "parcel" : "parcels"}`;
  return edited === 0 ? `${parcels} · none edited` : `${parcels} · ${edited} edited`;
}
