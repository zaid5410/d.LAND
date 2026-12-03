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

/**
 * Saves one action tracker edit.
 *
 * The input is untrusted (it comes from a form), so it is validated here with
 * validateActionEdit() first; an invalid edit writes nothing. A valid edit is
 * saved, with an `update` entry in `action_history`, in one transaction. The
 * version check is part of the write statement itself, so two saves made from
 * the same version cannot both succeed.
 */
export async function updateActionRow(input: unknown): Promise<UpdateActionResult> {
  try {
    return await saveEdit(input);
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

function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23503";
}

async function saveEdit(input: unknown): Promise<UpdateActionResult> {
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
      `INSERT INTO action_history (parcel_id, event, before, after) VALUES ($1, 'update', $2::jsonb, $3::jsonb)`,
      [row.parcelId, before ? JSON.stringify(before) : null, JSON.stringify(row)],
    );
    return { ok: true, row };
  });
}

/**
 * Deletes every saved row, which restores all the defaults, and records one
 * `reset` entry in `action_history`. Returns how many rows were deleted.
 */
export async function resetActionRows(): Promise<{ deleted: number }> {
  return withTransaction(async (client) => {
    const deleted = await client.query("DELETE FROM action_rows");
    await client.query(`INSERT INTO action_history (event) VALUES ('reset')`);
    return { deleted: deleted.rowCount ?? 0 };
  });
}

async function parcelExists(client: Queryable, parcelId: string): Promise<boolean> {
  const { rowCount } = await client.query("SELECT 1 FROM parcels WHERE id = $1", [parcelId]);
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
