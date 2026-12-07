import "server-only";
import {
  changeSummary,
  NOTHING_CHANGED,
  pickFacts,
  sameFacts,
  validateFactsEdit,
  validateParcelEdit,
  type FactsEditErrors,
  type ParcelFacts,
} from "../parcel-edit";
import type { Parcel } from "../types";
import { validateParcels } from "../validation";
import { isLookupId, withTransaction, type Queryable } from "./client";
import { ParcelDataError, readParcelIn } from "./parcels";

// Editing a parcel's facts (ticket 37; ARCHITECTURE.md §9.2, §10.7, D27).
//
// One write path for every change: save, undo and revert to original. Each
// runs in ONE transaction that locks the parcel row first, reads the parcel,
// validates the whole edited parcel (lib/parcel-edit.ts) and only then writes
// the facts and one `change_log` entry with the whole parcel before and
// after. The version check is part of the UPDATE itself, so two saves made
// from the same version cannot both succeed. Nothing is ever written partly.

/** Shown when a change is refused because the parcel changed since the page loaded. */
export const EDIT_CONFLICT_MESSAGE = "This parcel was changed by someone else. Reload to see the latest version.";
/** Shown when Undo is pressed on an entry that is no longer the latest. */
export const UNDO_NOT_LATEST_MESSAGE =
  "Only the latest change can be undone, and this one is no longer the latest. Reload to see the history.";
export const ESTIMATED_LOT_MESSAGE =
  "An estimated lot's facts cannot be changed: they are a share of a learning figure's totals (D25).";
export const ALREADY_ORIGINAL_MESSAGE = "This parcel already matches its original version.";
export const NO_ORIGINAL_MESSAGE = "This parcel has no original version to go back to.";

export type ParcelEditOutcome =
  | { ok: true; version: number; entryId: string }
  /** The input failed validation, or would change nothing. Field-level messages; nothing was written. */
  | { ok: false; reason: "invalid"; errors: FactsEditErrors }
  /** The parcel or its history moved on since the page loaded. Nothing was written. */
  | { ok: false; reason: "conflict"; message: string }
  /** The change is not allowed for this parcel (an estimated lot, no original, nothing to revert). */
  | { ok: false; reason: "refused"; message: string }
  | { ok: false; reason: "not_found" };

/** `parcels.version` is a Postgres integer. */
const MAX_VERSION = 2_147_483_647;

type ChangeEvent = "update" | "undo" | "revert";

interface Locked {
  version: number;
  parcel: Parcel;
}

/** Locks the parcel row until the transaction ends, and reads the parcel. Null if there is none. */
async function lockParcel(client: Queryable, id: string): Promise<Locked | null> {
  const { rows } = await client.query("SELECT version FROM parcels WHERE id = $1 FOR UPDATE", [id]);
  const row = rows[0] as { version: number } | undefined;
  if (!row) return null;
  const parcel = await readParcelIn(client, id);
  return parcel ? { version: row.version, parcel } : null;
}

/**
 * Writes `facts` over the parcel at `fromVersion`, adds 1 to its version and
 * appends a change log entry with the whole parcel before and after. Returns
 * null if the stored version is no longer `fromVersion`.
 */
async function writeFacts(
  client: Queryable,
  before: Parcel,
  facts: ParcelFacts,
  fromVersion: number,
  userId: string,
  event: ChangeEvent,
  summary: string,
  undoes: string | null = null,
): Promise<{ version: number; entryId: string } | null> {
  const { rows } = await client.query(
    `UPDATE parcels
        SET district = $3, ministry = $4, area_ha = $5, utilisation = $6, title_status = $7,
            annual_holding_cost_myr = $8, indicative_value_myr = $9, lat = $10, lng = $11,
            version = version + 1, updated_at = now(), updated_by = $12
      WHERE id = $1 AND version = $2
     RETURNING version`,
    [
      before.id,
      fromVersion,
      facts.district,
      facts.ministry,
      facts.areaHa,
      facts.utilisation,
      facts.titleStatus,
      facts.annualHoldingCostMyr,
      facts.indicativeValueMyr,
      facts.location?.lat ?? null,
      facts.location?.lng ?? null,
      userId,
    ],
  );
  const updated = rows[0] as { version: number } | undefined;
  if (!updated) return null;
  const after: Parcel = { ...before, ...pickFacts(facts) };
  const entry = await client.query(
    `INSERT INTO change_log (entity, entity_id, event, before, after, summary, undoes, changed_by)
     VALUES ('parcel', $1, $2, $3::jsonb, $4::jsonb, $5, $6, $7)
     RETURNING id::text AS id`,
    [before.id, event, JSON.stringify(before), JSON.stringify(after), summary, undoes, userId],
  );
  return { version: updated.version, entryId: (entry.rows[0] as { id: string }).id };
}

/** The version a form sent, if it is one the column could hold. */
function formVersion(input: unknown): number | null {
  if (typeof input !== "object" || input === null) return null;
  const version = (input as { version?: unknown }).version;
  return typeof version === "number" && Number.isSafeInteger(version) && version >= 0 ? version : null;
}

/**
 * Saves the Facts form for parcel `id` (ticket 37). `input` is untrusted: it
 * is validated here, inside the transaction, against the parcel as stored.
 * `userId` is the signed-in administrator, recorded in the change log.
 */
export async function saveParcelFacts(id: unknown, input: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  return withTransaction(async (client) => {
    const locked = await lockParcel(client, id);
    if (!locked) return { ok: false, reason: "not_found" };
    const { parcel, version } = locked;
    if (parcel.estimateOf !== undefined) return { ok: false, reason: "refused", message: ESTIMATED_LOT_MESSAGE };

    const form = validateFactsEdit(input, parcel.state);
    if (!form.ok) {
      // A stale version is a conflict, whatever else is wrong with the form.
      const sent = formVersion(input);
      if (sent !== null && sent !== version) return { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE };
      return { ok: false, reason: "invalid", errors: form.errors };
    }
    if (form.data.version !== version || form.data.version > MAX_VERSION) {
      return { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE };
    }
    if (sameFacts(parcel, form.data.facts)) return { ok: false, reason: "invalid", errors: { form: NOTHING_CHANGED } };

    const edit = validateParcelEdit(parcel, { ...parcel, ...form.data.facts });
    if (!edit.ok) return { ok: false, reason: "invalid", errors: { form: edit.errors.join(" ") } };

    const written = await writeFacts(client, parcel, edit.data, version, userId, "update", changeSummary(parcel, edit.data, NOTHING_CHANGED));
    return written ? { ok: true, ...written } : { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE };
  });
}

/** A change log entry ID, as the page sends it back: the digits of a positive bigint. */
function entryIdOf(value: unknown): string | null {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/.test(value)) return null;
  return BigInt(value) <= 9_223_372_036_854_775_807n ? value : null;
}

interface StoredEntry {
  id: string;
  before: unknown;
  after: unknown;
}

/**
 * Undoes the parcel's latest change (ticket 37): writes the entry's `before`
 * as a new `undo` entry that names it. Refused if `entryId` is no longer the
 * parcel's latest entry, because later changes were made on top of it.
 */
export async function undoLatestChange(id: unknown, entryId: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  const wanted = entryIdOf(entryId);
  if (wanted === null) return { ok: false, reason: "conflict", message: UNDO_NOT_LATEST_MESSAGE };
  return withTransaction(async (client) => {
    const locked = await lockParcel(client, id);
    if (!locked) return { ok: false, reason: "not_found" };
    const { parcel, version } = locked;
    const { rows } = await client.query(
      `SELECT id::text AS id, before, after FROM change_log
        WHERE entity = 'parcel' AND entity_id = $1
        ORDER BY id DESC LIMIT 1`,
      [id],
    );
    const latest = rows[0] as StoredEntry | undefined;
    if (!latest || latest.id !== wanted) return { ok: false, reason: "conflict", message: UNDO_NOT_LATEST_MESSAGE };

    // The parcel must still be what the entry left it as.
    const after = validateParcels([latest.after]);
    if (!after.ok || !sameFacts(after.data[0]!, parcel)) {
      return { ok: false, reason: "refused", message: "The parcel no longer matches this change, so it cannot be undone." };
    }
    const target = validateParcelEdit(parcel, latest.before);
    if (!target.ok) {
      return { ok: false, reason: "refused", message: `This change cannot be undone: ${target.errors.join(" ")}` };
    }
    const summary = `Undid change ${latest.id}: ${changeSummary(parcel, target.data, "no fact changed")}`;
    const written = await writeFacts(client, parcel, target.data, version, userId, "undo", summary, latest.id);
    return written ? { ok: true, ...written } : { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE };
  });
}

/**
 * Puts the parcel's facts back to its original version (`parcel_originals`,
 * written by the seed) as a new `revert` entry (ticket 37). `version` is the
 * version the page showed. Refused when the parcel already matches.
 */
export async function revertToOriginal(id: unknown, version: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  return withTransaction(async (client) => {
    const locked = await lockParcel(client, id);
    if (!locked) return { ok: false, reason: "not_found" };
    const { parcel } = locked;
    if (typeof version !== "number" || version !== locked.version) {
      return { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE };
    }
    const original = await readOriginal(client, id);
    if (!original) return { ok: false, reason: "refused", message: NO_ORIGINAL_MESSAGE };
    if (sameFacts(parcel, original)) return { ok: false, reason: "refused", message: ALREADY_ORIGINAL_MESSAGE };
    const target = validateParcelEdit(parcel, original);
    if (!target.ok) {
      return { ok: false, reason: "refused", message: `The original version cannot be restored here: ${target.errors.join(" ")}` };
    }
    const summary = `Reverted to original: ${changeSummary(parcel, target.data, "no fact changed")}`;
    const written = await writeFacts(client, parcel, target.data, locked.version, userId, "revert", summary);
    return written ? { ok: true, ...written } : { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE };
  });
}

/** The parcel as the seed left it, validated, or null if it has none. Invalid stored data throws. */
async function readOriginal(client: Queryable, id: string): Promise<Parcel | null> {
  const { rows } = await client.query("SELECT data FROM parcel_originals WHERE parcel_id = $1", [id]);
  const row = rows[0] as { data: unknown } | undefined;
  if (!row) return null;
  const result = validateParcels([row.data]);
  if (!result.ok) throw new ParcelDataError(result.issues);
  return result.data[0]!;
}

// ---------------------------------------------------------------------------
// Reading, for the edit page
// ---------------------------------------------------------------------------

/** One change log entry, for the parcel's history (newest first). */
export interface ParcelChange {
  /** The entry's ID (a bigint, as text). */
  id: string;
  event: ChangeEvent;
  summary: string;
  /** The editor's name, or null if it is not recorded (a deleted account). */
  changedBy: string | null;
  /** ISO timestamp. */
  changedAt: string;
  /** For an `undo`, the entry it reversed. */
  undoes: string | null;
}

/** How many history entries the edit page shows. */
export const HISTORY_LIMIT = 100;

export interface ParcelForEdit {
  parcel: Parcel;
  /** The version a save must name. */
  version: number;
  /** The last editor's name and when, or nulls if never edited (or the account is gone). */
  updatedAt: string | null;
  updatedBy: string | null;
  /** The parcel as the seed left it, or null if it has none. */
  original: Parcel | null;
  /** Newest first, at most HISTORY_LIMIT entries. */
  history: ParcelChange[];
  /** Whether there are more entries than `history` holds. */
  moreHistory: boolean;
}

/**
 * Everything the edit page shows for one parcel, read in one snapshot, or
 * null if there is no such parcel. Stored data that fails validation throws,
 * as it does in getParcel().
 */
export async function getParcelForEdit(id: string): Promise<ParcelForEdit | null> {
  if (!isLookupId(id)) return null;
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT p.version, p.updated_at, u.name AS updated_by
         FROM parcels p LEFT JOIN users u ON u.id = p.updated_by
        WHERE p.id = $1`,
      [id],
    );
    const row = rows[0] as { version: number; updated_at: Date | null; updated_by: string | null } | undefined;
    if (!row) return null;
    const parcel = await readParcelIn(client, id);
    if (!parcel) return null;
    const original = await readOriginal(client, id);
    const entries = await client.query(
      `SELECT c.id::text AS id, c.event, c.summary, u.name AS changed_by, c.changed_at, c.undoes::text AS undoes
         FROM change_log c LEFT JOIN users u ON u.id = c.changed_by
        WHERE c.entity = 'parcel' AND c.entity_id = $1
        ORDER BY c.id DESC
        LIMIT $2`,
      [id, HISTORY_LIMIT + 1],
    );
    const history = (entries.rows as { id: string; event: ChangeEvent; summary: string; changed_by: string | null; changed_at: Date; undoes: string | null }[]).map(
      (e): ParcelChange => ({
        id: e.id,
        event: e.event,
        summary: e.summary,
        changedBy: e.changed_by,
        changedAt: e.changed_at.toISOString(),
        undoes: e.undoes,
      }),
    );
    return {
      parcel,
      version: row.version,
      updatedAt: row.updated_at?.toISOString() ?? null,
      updatedBy: row.updated_by,
      original,
      history: history.slice(0, HISTORY_LIMIT),
      moreHistory: history.length > HISTORY_LIMIT,
    };
  }, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
}
