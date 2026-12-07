import "server-only";
import type { ActionRow } from "../types";
import { validateActionEdit, type ActionEdit, type ActionEditErrors } from "../validation";
import { isLookupId, query, withTransaction, type Queryable } from "./client";

// Saved action tracker edits (ARCHITECTURE.md §9.2, §10.4).
//
// Default rows are computed (lib/actions.ts) and never stored. A parcel has a
// row in `action_rows` only once someone saves an edit to it. Every row has a
// `version`: a default row is version 0, the first save stores version 1, and
// each later save adds 1. A save names the version it was edited from, and is
// rejected if the stored row has moved on, so an edit is never silently
// overwritten.

/** Shown when a save is rejected because the row changed since it was loaded. */
export const CONFLICT_MESSAGE = "This row was changed by someone else. Reload to see the latest version.";

export type UpdateActionResult =
  | { ok: true; row: ActionRow }
  /** The edit failed validation. Field-level messages for the form; nothing was written. */
  | { ok: false; reason: "invalid"; errors: ActionEditErrors }
  /** The row changed since it was loaded (or was reset). Nothing was written. */
  | { ok: false; reason: "conflict"; errors: { form: string } };

/** `action_rows.version` is a Postgres integer. */
const MAX_VERSION = 2_147_483_647;

interface StoredRow {
  parcel_id: string;
  responsible_agency: string;
  next_action: string;
  approval_status: ActionRow["approvalStatus"];
  due_date: string | null;
  review_trigger: string;
  version: number;
  updated_at: Date;
}

const COLUMNS = `parcel_id, responsible_agency, next_action, approval_status,
  to_char(due_date, 'YYYY-MM-DD') AS due_date, review_trigger, version, updated_at`;

function toActionRow(row: StoredRow): ActionRow {
  return Object.freeze({
    parcelId: row.parcel_id,
    responsibleAgency: row.responsible_agency,
    nextAction: row.next_action,
    approvalStatus: row.approval_status,
    dueDate: row.due_date,
    reviewTrigger: row.review_trigger,
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
  });
}

/** Every saved row, ordered by parcel ID. Parcels with no saved row are not listed. */
export async function getActionRows(): Promise<readonly ActionRow[]> {
  const rows = await query<StoredRow>(`SELECT ${COLUMNS} FROM action_rows ORDER BY parcel_id COLLATE "C"`);
  return Object.freeze(rows.map(toActionRow));
}

/** Who last changed a saved row, and when (ticket 22). */
export interface ActionChange {
  parcelId: string;
  /** The editor's name, or null if it was not recorded (an edit from before ticket 22, or a deleted account). */
  changedBy: string | null;
  /** ISO timestamp. */
  changedAt: string;
}

/**
 * The latest `update` history entry of every parcel that has a saved row,
 * with the editor's name. Parcels showing their default (never edited, or
 * reset since) are not listed.
 */
export async function getActionChanges(): Promise<readonly ActionChange[]> {
  const rows = await query<{ parcel_id: string; name: string | null; changed_at: Date }>(
    `SELECT DISTINCT ON (h.parcel_id) h.parcel_id, u.name, h.changed_at
       FROM action_history h
       JOIN action_rows r ON r.parcel_id = h.parcel_id
       LEFT JOIN users u ON u.id = h.changed_by
      WHERE h.event = 'update'
      ORDER BY h.parcel_id, h.id DESC`,
  );
  return Object.freeze(
    rows.map((r) => Object.freeze({ parcelId: r.parcel_id, changedBy: r.name, changedAt: r.changed_at.toISOString() })),
  );
}

/**
 * Saves one action tracker edit.
 *
 * The input is untrusted (it comes from a form), so it is validated here with
 * validateActionEdit() first; an invalid edit writes nothing. A valid edit is
 * saved, with an `update` entry in `action_history`, in one transaction. The
 * version check is part of the write statement itself, so two saves made from
 * the same version cannot both succeed. `changedBy` is the signed-in user's ID,
 * recorded in the history entry (ticket 22).
 */
export async function updateActionRow(input: unknown, changedBy: string): Promise<UpdateActionResult> {
  try {
    return await saveEdit(input, changedBy);
  } catch (error) {
    // The parcel was deleted (by a re-seed) after it was checked above. The
    // foreign key rejected the write and the transaction was rolled back.
    if (isForeignKeyViolation(error)) {
      return { ok: false, reason: "invalid", errors: { parcelId: UNKNOWN_PARCEL_MESSAGE } };
    }
    throw error;
  }
}

const UNKNOWN_PARCEL_MESSAGE = "This parcel does not exist. Reload the page to see the current list.";

/**
 * A foreign-key violation on a parcel ID. One on `changed_by` (the editor's
 * account was deleted mid-save) is not about the parcel, so it is rethrown.
 */
function isForeignKeyViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  return code === "23503" && constraint !== "action_history_changed_by_fkey";
}

async function saveEdit(input: unknown, changedBy: string): Promise<UpdateActionResult> {
  return withTransaction(async (client) => {
    const parcelId = typeof input === "object" && input !== null ? (input as { parcelId?: unknown }).parcelId : undefined;
    const known = isLookupId(parcelId) ? await parcelExists(client, parcelId) : false;
    const result = validateActionEdit(input, known ? [parcelId as string] : []);
    if (!result.ok) return { ok: false, reason: "invalid", errors: result.errors };

    const edit = result.data;
    // A version the column cannot hold was never stored, so the row has moved on from it.
    if (edit.version > MAX_VERSION) return { ok: false, reason: "conflict", errors: { form: CONFLICT_MESSAGE } };
    const before = edit.version === 0 ? null : await lockedRow(client, edit.parcelId);
    const saved = edit.version === 0 ? await insertFirst(client, edit) : await updateFrom(client, edit);
    if (!saved) return { ok: false, reason: "conflict", errors: { form: CONFLICT_MESSAGE } };

    const row = toActionRow(saved);
    await client.query(
      `INSERT INTO action_history (parcel_id, event, before, after, changed_by) VALUES ($1, 'update', $2::jsonb, $3::jsonb, $4)`,
      [row.parcelId, before ? JSON.stringify(before) : null, JSON.stringify(row), changedBy],
    );
    return { ok: true, row };
  });
}

/**
 * Deletes every saved row of a parcel that is not archived, which restores
 * all the defaults the tracker shows, and records one
 * `reset` entry in `action_history`, naming `changedBy` (the signed-in
 * user's ID). Returns how many rows were deleted.
 */
export async function resetActionRows(changedBy: string): Promise<{ deleted: number }> {
  return withTransaction(async (client) => {
    // An archived parcel's saved row is kept for when it is restored (ticket 39).
    const deleted = await client.query(
      "DELETE FROM action_rows WHERE parcel_id IN (SELECT id FROM parcels WHERE archived_at IS NULL)",
    );
    await client.query(`INSERT INTO action_history (event, changed_by) VALUES ('reset', $1)`, [changedBy]);
    return { deleted: deleted.rowCount ?? 0 };
  });
}

async function parcelExists(client: Queryable, parcelId: string): Promise<boolean> {
  // An archived parcel is not shown, so its row cannot be saved (ticket 39).
  // FOR SHARE: an archive waits for this save, and this save for an archive.
  const { rowCount } = await client.query("SELECT 1 FROM parcels WHERE id = $1 AND archived_at IS NULL FOR SHARE", [parcelId]);
  return (rowCount ?? 0) > 0;
}

/** The stored row before the edit, locked until the transaction ends. */
async function lockedRow(client: Queryable, parcelId: string): Promise<ActionRow | null> {
  const { rows } = await client.query(`SELECT ${COLUMNS} FROM action_rows WHERE parcel_id = $1 FOR UPDATE`, [parcelId]);
  const row = rows[0] as StoredRow | undefined;
  return row ? toActionRow(row) : null;
}

/** First save of a default row (version 0). Fails if someone saved the row first. */
async function insertFirst(client: Queryable, edit: ActionEdit): Promise<StoredRow | null> {
  const { rows } = await client.query(
    `INSERT INTO action_rows
       (parcel_id, responsible_agency, next_action, approval_status, due_date, review_trigger, version)
     VALUES ($1, $2, $3, $4, $5::date, $6, 1)
     ON CONFLICT (parcel_id) DO NOTHING
     RETURNING ${COLUMNS}`,
    [edit.parcelId, edit.responsibleAgency, edit.nextAction, edit.approvalStatus, edit.dueDate, edit.reviewTrigger],
  );
  return (rows[0] as StoredRow | undefined) ?? null;
}

/** A save of an already-saved row. Fails if the stored version is not the one edited (or the row was reset). */
async function updateFrom(client: Queryable, edit: ActionEdit): Promise<StoredRow | null> {
  const { rows } = await client.query(
    `UPDATE action_rows
        SET responsible_agency = $3, next_action = $4, approval_status = $5, due_date = $6::date,
            review_trigger = $7, version = version + 1, updated_at = now()
      WHERE parcel_id = $1 AND version = $2
     RETURNING ${COLUMNS}`,
    [
      edit.parcelId,
      edit.version,
      edit.responsibleAgency,
      edit.nextAction,
      edit.approvalStatus,
      edit.dueDate,
      edit.reviewTrigger,
    ],
  );
  return (rows[0] as StoredRow | undefined) ?? null;
}
