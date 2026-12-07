import "server-only";
import {
  changeSummary,
  NOTHING_CHANGED,
  NOTHING_TO_SAVE,
  sameParcel,
  validateFactsEdit,
  validateOptionsEdit,
  validateParcelEdit,
} from "../parcel-edit";
import { insertTable, TABLES, toRows } from "../parcel-rows";
import type { Parcel } from "../types";
import { validateParcels } from "../validation";
import { isLookupId, withTransaction, type Queryable } from "./client";
import { ParcelDataError, readParcelIn } from "./parcels";

// Editing a parcel (tickets 37 and 38; ARCHITECTURE.md §9.2, §10.7, D27).
//
// One write path for every change: the Facts form, the Options and evidence
// form, undo and revert to original. Each runs in ONE transaction that locks
// the parcel row first, reads the parcel, validates the whole edited parcel
// (lib/parcel-edit.ts) and only then writes: the facts with the version check
// in the UPDATE itself (so two saves made from the same version cannot both
// succeed), the parcel's rows in the six tables under it (replaced, with the
// same row building as the seed: lib/parcel-rows.ts), and one `change_log`
// entry with the whole parcel before and after. Nothing is ever written partly.

/** Shown when a change is refused because the parcel changed since the page loaded. */
export const EDIT_CONFLICT_MESSAGE = "This parcel was changed by someone else. Reload to see the latest version.";
/** Shown when Undo is pressed on an entry that is no longer the latest. */
export const UNDO_NOT_LATEST_MESSAGE =
  "Only the latest change can be undone, and this one is no longer the latest. Reload to see the history.";
export const ESTIMATED_LOT_MESSAGE =
  "An estimated lot's facts cannot be changed: they are a share of a learning figure's totals (D25).";
export const ALREADY_ORIGINAL_MESSAGE = "This parcel already matches its original version.";
export const NO_ORIGINAL_MESSAGE = "This parcel has no original version to go back to.";

/** Field-level messages: a form field's name or path, or `form` and `version`. */
export type EditErrors = Partial<Record<string, string>>;

export type ParcelEditOutcome =
  | { ok: true; version: number; entryId: string }
  /** The input failed validation, or would change nothing. Field-level messages; nothing was written. */
  | { ok: false; reason: "invalid"; errors: EditErrors }
  /** The parcel or its history moved on since the page loaded. Nothing was written. */
  | { ok: false; reason: "conflict"; message: string }
  /** The change is not allowed for this parcel (an estimated lot's facts, no original, nothing to revert). */
  | { ok: false; reason: "refused"; message: string }
  | { ok: false; reason: "not_found" };

type Refusal = Exclude<ParcelEditOutcome, { ok: true }>;

/** `parcels.version` is a Postgres integer. */
const MAX_VERSION = 2_147_483_647;

type ChangeEvent = "update" | "undo" | "revert";

const conflict: Refusal = { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE };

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

/** The six tables under `parcels`, in insert order (parents before children). */
const CHILD_TABLES = TABLES.filter(({ table }) => table !== "parcels");

/**
 * Writes `after` over the parcel at `fromVersion`: its facts, with 1 added to
 * its version, and its evidence, options, checks, ratings and citations,
 * replaced. Then appends a change log entry with the whole parcel before and
 * after. Returns null, having written nothing, if the stored version is no
 * longer `fromVersion`. `after` must already be validated (validateParcelEdit).
 */
async function writeParcel(
  client: Queryable,
  before: Parcel,
  after: Parcel,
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
      after.district,
      after.ministry,
      after.areaHa,
      after.utilisation,
      after.titleStatus,
      after.annualHoldingCostMyr,
      after.indicativeValueMyr,
      after.location?.lat ?? null,
      after.location?.lng ?? null,
      userId,
    ],
  );
  const updated = rows[0] as { version: number } | undefined;
  if (!updated) return null;

  // Deleting the evidence and options removes their checks, ratings and
  // citations too (ON DELETE CASCADE), so the parcel's rows are rebuilt whole.
  await client.query("DELETE FROM evidence WHERE parcel_id = $1", [before.id]);
  await client.query("DELETE FROM options WHERE parcel_id = $1", [before.id]);
  const childRows = toRows([after]);
  for (const { table, columns } of CHILD_TABLES) await insertTable(client, table, columns, childRows[table]);

  const entry = await client.query(
    `INSERT INTO change_log (entity, entity_id, event, before, after, summary, undoes, changed_by)
     VALUES ('parcel', $1, $2, $3::jsonb, $4::jsonb, $5, $6, $7)
     RETURNING id::text AS id`,
    [before.id, event, JSON.stringify(before), JSON.stringify(after), summary, undoes, userId],
  );
  return { version: updated.version, entryId: (entry.rows[0] as { id: string }).id };
}

/** What a form makes of the stored parcel: the whole draft, the version it was made from, and the "nothing changed" message. */
type Draft = { draft: unknown; version: number; nothing: string };

/**
 * The shared save: lock, let `build` turn the stored parcel into a draft (or
 * refuse), check the version, validate the whole draft, refuse a draft that
 * changes nothing, then write it as one `update` entry.
 */
async function saveDraftIn(
  client: Queryable,
  id: string,
  userId: string,
  build: (current: Parcel, version: number) => Draft | Refusal,
): Promise<ParcelEditOutcome> {
  const locked = await lockParcel(client, id);
  if (!locked) return { ok: false, reason: "not_found" };
  const { parcel, version } = locked;
  const built = build(parcel, version);
  if ("reason" in built) return built;
  if (built.version !== version || built.version > MAX_VERSION) return conflict;

  const edit = validateParcelEdit(parcel, built.draft);
  if (!edit.ok) return { ok: false, reason: "invalid", errors: { form: edit.errors.join(" ") } };
  if (sameParcel(parcel, edit.data)) return { ok: false, reason: "invalid", errors: { form: built.nothing } };

  const written = await writeParcel(client, parcel, edit.data, version, userId, "update", changeSummary(parcel, edit.data, built.nothing));
  return written ? { ok: true, ...written } : conflict;
}

/** The version a form sent, if it is one the column could hold. */
function formVersion(input: unknown): number | null {
  if (typeof input !== "object" || input === null) return null;
  const version = (input as { version?: unknown }).version;
  return typeof version === "number" && Number.isSafeInteger(version) && version >= 0 ? version : null;
}

/**
 * Saves a whole edited parcel (ticket 38, §10.7): `draft` is untrusted and is
 * validated here against the parcel as stored; `version` is the version it
 * was made from. Every change in the app is written through this path.
 */
export async function saveParcelEdit(id: unknown, draft: unknown, version: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) return conflict;
  return withTransaction((client) => saveDraftIn(client, id, userId, () => ({ draft, version, nothing: NOTHING_TO_SAVE })));
}

/**
 * Saves the Facts form for parcel `id` (ticket 37). `input` is untrusted: it
 * is validated here, inside the transaction, against the parcel as stored.
 * `userId` is the signed-in administrator, recorded in the change log.
 */
export async function saveParcelFacts(id: unknown, input: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  return withTransaction((client) =>
    saveDraftIn(client, id, userId, (parcel, version) => {
      if (parcel.estimateOf !== undefined) return { ok: false, reason: "refused", message: ESTIMATED_LOT_MESSAGE };
      const form = validateFactsEdit(input, parcel.state);
      if (!form.ok) {
        // A stale version is a conflict, whatever else is wrong with the form.
        const sent = formVersion(input);
        if (sent !== null && sent !== version) return conflict;
        return { ok: false, reason: "invalid", errors: form.errors };
      }
      return { draft: { ...parcel, ...form.data.facts }, version: form.data.version, nothing: NOTHING_CHANGED };
    }),
  );
}

/**
 * Saves the Options and evidence form for parcel `id` (ticket 38): its
 * evidence list and its options, with their checks and ratings. `input` is
 * untrusted and validated here against the parcel as stored. Allowed on an
 * estimated lot, whose facts stay as they are.
 */
export async function saveParcelOptions(id: unknown, input: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  return withTransaction((client) =>
    saveDraftIn(client, id, userId, (parcel, version) => {
      // A stale form may name evidence or options that are gone: say so first.
      const sent = formVersion(input);
      if (sent !== null && sent !== version) return conflict;
      const form = validateOptionsEdit(input, parcel);
      if (!form.ok) return { ok: false, reason: "invalid", errors: form.errors };
      return {
        draft: { ...parcel, evidence: form.data.evidence, options: form.data.options },
        version: form.data.version,
        nothing: NOTHING_TO_SAVE,
      };
    }),
  );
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
 * Undoes the parcel's latest change (tickets 37 and 38): writes the entry's
 * `before`, the whole parcel, as a new `undo` entry that names it. Refused if
 * `entryId` is no longer the parcel's latest entry, because later changes
 * were made on top of it.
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
        ORDER BY change_log.id DESC LIMIT 1`,
      [id],
    );
    const latest = rows[0] as StoredEntry | undefined;
    if (!latest || latest.id !== wanted) return { ok: false, reason: "conflict", message: UNDO_NOT_LATEST_MESSAGE };

    // The parcel must still be exactly what the entry left it as.
    const after = validateParcels([latest.after]);
    if (!after.ok || !sameParcel(after.data[0]!, parcel)) {
      return { ok: false, reason: "refused", message: "The parcel no longer matches this change, so it cannot be undone." };
    }
    const target = validateParcelEdit(parcel, latest.before);
    if (!target.ok) {
      return { ok: false, reason: "refused", message: `This change cannot be undone: ${target.errors.join(" ")}` };
    }
    const summary = `Undid change ${latest.id}: ${changeSummary(parcel, target.data, "nothing changed")}`;
    const written = await writeParcel(client, parcel, target.data, version, userId, "undo", summary, latest.id);
    return written ? { ok: true, ...written } : conflict;
  });
}

/**
 * Puts the whole parcel back to its original version (`parcel_originals`,
 * written by the seed): facts, evidence and options, as a new `revert` entry
 * (tickets 37 and 38). `version` is the version the page showed. Refused when
 * the parcel already matches.
 */
export async function revertToOriginal(id: unknown, version: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  return withTransaction(async (client) => {
    const locked = await lockParcel(client, id);
    if (!locked) return { ok: false, reason: "not_found" };
    const { parcel } = locked;
    if (typeof version !== "number" || version !== locked.version) return conflict;
    const original = await readOriginal(client, id);
    if (!original) return { ok: false, reason: "refused", message: NO_ORIGINAL_MESSAGE };
    if (sameParcel(parcel, original)) return { ok: false, reason: "refused", message: ALREADY_ORIGINAL_MESSAGE };
    const target = validateParcelEdit(parcel, original);
    if (!target.ok) {
      return { ok: false, reason: "refused", message: `The original version cannot be restored here: ${target.errors.join(" ")}` };
    }
    const summary = `Reverted to original: ${changeSummary(parcel, target.data, "nothing changed")}`;
    const written = await writeParcel(client, parcel, target.data, locked.version, userId, "revert", summary);
    return written ? { ok: true, ...written } : conflict;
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
