import "server-only";
import {
  canUndo,
  changeSummary,
  newParcel,
  nextParcelId,
  NOTHING_CHANGED,
  NOTHING_TO_SAVE,
  sameParcel,
  validateFactsEdit,
  validateNewParcelForm,
  validateOptionsEdit,
  validateParcelEdit,
  withFacts,
  type ChangeEventName,
  type NewParcelErrors,
} from "../parcel-edit";
import { insertTable, TABLES, toRows } from "../parcel-rows";
import { validateScreeningEdit } from "../screening";
import type { Parcel } from "../types";
import { validateParcels } from "../validation";
import { isLookupId, query, withTransaction, type Queryable } from "./client";
import { ParcelDataError, readParcelIn } from "./parcels";

// Editing, adding and archiving a parcel (tickets 37–39; ARCHITECTURE.md §9.2,
// §10.7, D27).
//
// One write path for every change: the Facts form, the Options and evidence
// form, undo and revert to original. Each runs in ONE transaction that locks
// the parcel row first, reads the parcel, validates the whole edited parcel
// (lib/parcel-edit.ts) and only then writes: the facts with the version check
// in the UPDATE itself (so two saves made from the same version cannot both
// succeed), the parcel's rows in the tables under it (replaced, with the
// same row building as the seed: lib/parcel-rows.ts), and one `change_log`
// entry with the whole parcel before and after. Nothing is ever written partly.
//
// Ticket 39 adds three changes beside it: createParcel (a new parcel and a
// `create` entry), and archiveParcel and restoreParcel (set or clear
// `archived_at`, with 1 added to the version and an `archive` or `restore`
// entry). An archived parcel cannot be edited: every edit treats it as not
// found, as every screen does.

/** Shown when a change is refused because the parcel changed since the page loaded. */
export const EDIT_CONFLICT_MESSAGE = "This parcel was changed by someone else. Reload to see the latest version.";
/** Shown when Undo is pressed on an entry that is no longer the latest. */
export const UNDO_NOT_LATEST_MESSAGE =
  "Only the latest change can be undone, and this one is no longer the latest. Reload to see the history.";
export const ESTIMATED_LOT_MESSAGE =
  "An estimated lot's facts cannot be changed: they are a share of a learning figure's totals (D25).";
export const ALREADY_ORIGINAL_MESSAGE = "This parcel already matches its original version.";
export const NO_ORIGINAL_MESSAGE = "This parcel has no original version to go back to.";
/** Shown when Undo is pressed on an add, archive or restore (ticket 39). */
export const CANNOT_UNDO_MESSAGE =
  "Adding, archiving and restoring cannot be undone here: Archive and Restore undo each other, and a parcel added by mistake is archived.";
export const ALREADY_ARCHIVED_MESSAGE = "This parcel is already archived.";
export const NOT_ARCHIVED_MESSAGE = "This parcel is not archived, so there is nothing to restore.";
/** Shown when a state has used every parcel number (ticket 39). */
export const NO_FREE_ID_MESSAGE = "This state has no free parcel ID left (the numbers go up to 999).";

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

type ChangeEvent = ChangeEventName;

const conflict: Refusal = { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE };

export interface Locked {
  version: number;
  parcel: Parcel;
  archived: boolean;
}

/**
 * Locks the parcel row until the transaction ends, and reads the parcel. Null
 * if there is none, or if it is archived unless `includeArchived` (ticket 39:
 * only archive and restore act on an archived parcel). Also used by the land
 * report write path (ticket 43, lib/db/land-reports.ts).
 */
export async function lockParcel(client: Queryable, id: string, includeArchived = false): Promise<Locked | null> {
  const { rows } = await client.query("SELECT version, archived_at IS NOT NULL AS archived FROM parcels WHERE id = $1 FOR UPDATE", [id]);
  const row = rows[0] as { version: number; archived: boolean } | undefined;
  if (!row || (row.archived && !includeArchived)) return null;
  const parcel = await readParcelIn(client, id);
  return parcel ? { version: row.version, parcel, archived: row.archived } : null;
}

/** The tables under `parcels`, in insert order (parents before children). */
const CHILD_TABLES = TABLES.filter(({ table }) => table !== "parcels");

/**
 * Writes `after` over the parcel at `fromVersion`: its facts, with 1 added to
 * its version, and its evidence, options, checks, ratings, screening and
 * citations, replaced. Then appends a change log entry with the whole parcel before and
 * after. Returns null, having written nothing, if the stored version is no
 * longer `fromVersion`. `after` must already be validated (validateParcelEdit).
 * A land report (ticket 43) writes through it too, as a `report` entry.
 */
export async function writeParcel(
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
            land_record_ref = $13, version = version + 1, updated_at = now(), updated_by = $12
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
      after.landRecordRef ?? null,
    ],
  );
  const updated = rows[0] as { version: number } | undefined;
  if (!updated) return null;

  // Deleting the evidence and options removes their checks, ratings and
  // citations too (ON DELETE CASCADE), so the parcel's rows are rebuilt whole.
  // The screening (ticket 45) hangs off the parcel itself, so it is deleted too.
  await client.query("DELETE FROM screening_findings WHERE parcel_id = $1", [before.id]);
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
      return { draft: withFacts(parcel, form.data.facts), version: form.data.version, nothing: NOTHING_CHANGED };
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

/**
 * Saves the Climate screening form for parcel `id` (ticket 45, §10.11).
 * `input` is untrusted and validated here against the parcel as stored;
 * `version` is the version the form was made from. Allowed on an estimated
 * lot, whose facts stay as they are.
 */
export async function saveParcelScreening(id: unknown, input: unknown, version: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  return withTransaction((client) =>
    saveDraftIn(client, id, userId, (parcel, storedVersion) => {
      // A stale form may cite evidence that is gone: say so first.
      if (version !== storedVersion) return conflict;
      const form = validateScreeningEdit(input, parcel);
      if (!form.ok) return { ok: false, reason: "invalid", errors: form.errors };
      const draft: Parcel = { ...parcel };
      delete draft.screening;
      return { draft: { ...draft, ...form.data }, version: storedVersion, nothing: NOTHING_TO_SAVE };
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
  event: ChangeEvent;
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
      `SELECT id::text AS id, event, before, after FROM change_log
        WHERE entity = 'parcel' AND entity_id = $1
        ORDER BY change_log.id DESC LIMIT 1`,
      [id],
    );
    const latest = rows[0] as StoredEntry | undefined;
    if (!latest || latest.id !== wanted) return { ok: false, reason: "conflict", message: UNDO_NOT_LATEST_MESSAGE };
    if (!canUndo(latest.event)) return { ok: false, reason: "refused", message: CANNOT_UNDO_MESSAGE };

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
    const seeded = await readOriginal(client, id);
    if (!seeded) return { ok: false, reason: "refused", message: NO_ORIGINAL_MESSAGE };
    // An estimated lot's area follows its learning figure (ticket 40, D25):
    // reverting puts back its options and evidence, never an old share.
    const original = parcel.estimateOf !== undefined ? { ...seeded, areaHa: parcel.areaHa } : seeded;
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

// ---------------------------------------------------------------------------
// Adding, archiving and restoring (ticket 39)
// ---------------------------------------------------------------------------

export type CreateParcelOutcome =
  | { ok: true; id: string; version: number; entryId: string }
  /** The form failed validation. Field-level messages; nothing was written. */
  | { ok: false; reason: "invalid"; errors: NewParcelErrors }
  /** The state has no free parcel ID. Nothing was written. */
  | { ok: false; reason: "refused"; message: string };

/**
 * Two adds at once must not pick the same ID. A transaction-scoped advisory
 * lock needs no table privilege and is released when the transaction ends.
 */
const CREATE_LOCK_KEY = "dland.parcels.create";

/**
 * Adds a parcel from the untrusted Add form (ticket 39, §10.7): validates it,
 * gives it the next free ID for its state, over every parcel, archived ones
 * too, so an ID is never reused, and inserts it with one `retain` option and
 * every check and rating unknown (newParcel), then appends a `create` entry.
 * `userId` is the signed-in administrator.
 */
export async function createParcel(input: unknown, userId: string): Promise<CreateParcelOutcome> {
  const form = validateNewParcelForm(input);
  if (!form.ok) return { ok: false, reason: "invalid", errors: form.errors };
  const { state, facts } = form.data;
  return withTransaction(async (client): Promise<CreateParcelOutcome> => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [CREATE_LOCK_KEY]);
    const { rows } = await client.query("SELECT id FROM parcels WHERE state = $1", [state]);
    const id = nextParcelId(state, (rows as { id: string }[]).map((r) => r.id));
    if (id === null) return { ok: false, reason: "refused", message: NO_FREE_ID_MESSAGE };

    // The same checks as an edit, with the new parcel as its own "current".
    const built = newParcel(id, state, facts);
    const checked = validateParcelEdit(built, built);
    if (!checked.ok) return { ok: false, reason: "invalid", errors: { form: checked.errors.join(" ") } };
    const parcel = checked.data;

    // Only the columns the app role may insert (0009): `synthetic`,
    // `estimate_of` and `version` keep their defaults (true, NULL, 0).
    await client.query(
      `INSERT INTO parcels
         (id, state, district, ministry, area_ha, utilisation, title_status,
          annual_holding_cost_myr, indicative_value_myr, lat, lng, land_record_ref, created_by, updated_at, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $13, $12, now(), $12)`,
      [
        parcel.id,
        parcel.state,
        parcel.district,
        parcel.ministry,
        parcel.areaHa,
        parcel.utilisation,
        parcel.titleStatus,
        parcel.annualHoldingCostMyr,
        parcel.indicativeValueMyr,
        parcel.location?.lat ?? null,
        parcel.location?.lng ?? null,
        userId,
        parcel.landRecordRef ?? null,
      ],
    );
    const childRows = toRows([parcel]);
    for (const { table, columns } of CHILD_TABLES) await insertTable(client, table, columns, childRows[table]);

    const summary = `Added ${parcel.id}: ${parcel.state}, ${parcel.ministry}, ${parcel.areaHa} ha, with one Retain option to assess`;
    const entry = await client.query(
      `INSERT INTO change_log (entity, entity_id, event, before, after, summary, changed_by)
       VALUES ('parcel', $1, 'create', NULL, $2::jsonb, $3, $4)
       RETURNING id::text AS id`,
      [parcel.id, JSON.stringify(parcel), summary, userId],
    );
    return { ok: true, id: parcel.id, version: 0, entryId: (entry.rows[0] as { id: string }).id };
  });
}

/** Whether the parcel has a saved action tracker row. */
async function hasSavedAction(client: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await client.query("SELECT 1 FROM action_rows WHERE parcel_id = $1", [id]);
  return (rowCount ?? 0) > 0;
}

/**
 * Sets or clears the archive mark on the locked parcel at `fromVersion`, adds
 * 1 to its version, and appends an `archive` or `restore` entry with the
 * whole parcel as `before` and `after` (only the mark changes, and it is not
 * part of the parcel). Null, having written nothing, if the version moved on.
 */
async function writeArchive(
  client: Queryable,
  parcel: Parcel,
  fromVersion: number,
  userId: string,
  event: "archive" | "restore",
  summary: string,
): Promise<{ version: number; entryId: string } | null> {
  const archive = event === "archive";
  const { rows } = await client.query(
    `UPDATE parcels
        SET archived_at = CASE WHEN $3 THEN now() END, archived_by = CASE WHEN $3 THEN $4::uuid END,
            version = version + 1, updated_at = now(), updated_by = $4
      WHERE id = $1 AND version = $2
     RETURNING version`,
    [parcel.id, fromVersion, archive, userId],
  );
  const updated = rows[0] as { version: number } | undefined;
  if (!updated) return null;
  const snapshot = JSON.stringify(parcel);
  const entry = await client.query(
    `INSERT INTO change_log (entity, entity_id, event, before, after, summary, changed_by)
     VALUES ('parcel', $1, $2, $3::jsonb, $3::jsonb, $4, $5)
     RETURNING id::text AS id`,
    [parcel.id, event, snapshot, summary, userId],
  );
  return { version: updated.version, entryId: (entry.rows[0] as { id: string }).id };
}

/**
 * Archives a parcel (ticket 39): it is hidden from every screen, total, count
 * and the map, but nothing is deleted, its saved action tracker row is kept,
 * and it can be restored. `version` is the version the page showed.
 */
export async function archiveParcel(id: unknown, version: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  return withTransaction(async (client) => {
    const locked = await lockParcel(client, id, true);
    if (!locked) return { ok: false, reason: "not_found" };
    if (locked.archived) return { ok: false, reason: "refused", message: ALREADY_ARCHIVED_MESSAGE };
    if (typeof version !== "number" || version !== locked.version) return conflict;
    const kept = (await hasSavedAction(client, id)) ? "; its saved action tracker row is kept" : "";
    const summary = `Archived ${id}: hidden from every screen, total and the map${kept}`;
    const written = await writeArchive(client, locked.parcel, locked.version, userId, "archive", summary);
    return written ? { ok: true, ...written } : conflict;
  });
}

/**
 * Restores an archived parcel (ticket 39): it is shown again everywhere, as it
 * was when archived, with its saved action tracker row if it had one.
 * `version` is the version the archived list showed.
 */
export async function restoreParcel(id: unknown, version: unknown, userId: string): Promise<ParcelEditOutcome> {
  if (!isLookupId(id)) return { ok: false, reason: "not_found" };
  return withTransaction(async (client) => {
    const locked = await lockParcel(client, id, true);
    if (!locked) return { ok: false, reason: "not_found" };
    if (!locked.archived) return { ok: false, reason: "refused", message: NOT_ARCHIVED_MESSAGE };
    if (typeof version !== "number" || version !== locked.version) return conflict;
    const summary = `Restored ${id}: shown again on every screen`;
    const written = await writeArchive(client, locked.parcel, locked.version, userId, "restore", summary);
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
  /**
   * Whether it changed the parcel's area. On an estimated lot only a figure
   * edit does that (ticket 40), and it is undone on the figure, not here.
   */
  areaChanged: boolean;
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
  /** Whether it has a saved action tracker row, which archiving keeps (ticket 39). */
  hasSavedAction: boolean;
  /** Whether it was added in the app (ticket 39), so it has no original. */
  addedInApp: boolean;
}

/**
 * Everything the edit page shows for one parcel, read in one snapshot, or
 * null if there is no such parcel or it is archived (ticket 39). Stored data
 * that fails validation throws, as it does in getParcel().
 */
export async function getParcelForEdit(id: string): Promise<ParcelForEdit | null> {
  if (!isLookupId(id)) return null;
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT p.version, p.updated_at, u.name AS updated_by, p.created_by IS NOT NULL AS added_in_app,
              EXISTS (SELECT 1 FROM action_rows a WHERE a.parcel_id = p.id) AS has_saved_action
         FROM parcels p LEFT JOIN users u ON u.id = p.updated_by
        WHERE p.id = $1 AND p.archived_at IS NULL`,
      [id],
    );
    const row = rows[0] as
      | { version: number; updated_at: Date | null; updated_by: string | null; added_in_app: boolean; has_saved_action: boolean }
      | undefined;
    if (!row) return null;
    const parcel = await readParcelIn(client, id);
    if (!parcel) return null;
    const original = await readOriginal(client, id);
    const entries = await client.query(
      `SELECT c.id::text AS id, c.event, c.summary, u.name AS changed_by, c.changed_at, c.undoes::text AS undoes,
              (c.before -> 'areaHa') IS DISTINCT FROM (c.after -> 'areaHa') AS area_changed
         FROM change_log c LEFT JOIN users u ON u.id = c.changed_by
        WHERE c.entity = 'parcel' AND c.entity_id = $1
        ORDER BY c.id DESC
        LIMIT $2`,
      [id, HISTORY_LIMIT + 1],
    );
    const history = (
      entries.rows as {
        id: string;
        event: ChangeEvent;
        summary: string;
        changed_by: string | null;
        changed_at: Date;
        undoes: string | null;
        area_changed: boolean;
      }[]
    ).map(
      (e): ParcelChange => ({
        id: e.id,
        event: e.event,
        summary: e.summary,
        changedBy: e.changed_by,
        changedAt: e.changed_at.toISOString(),
        undoes: e.undoes,
        areaChanged: e.area_changed,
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
      hasSavedAction: row.has_saved_action,
      addedInApp: row.added_in_app,
    };
  }, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
}

// ---------------------------------------------------------------------------
// Reading, for the parcel list (ticket 39)
// ---------------------------------------------------------------------------

/** One parcel in the admin list: its facts for finding it, and its latest change. */
export interface ParcelListItem {
  id: string;
  state: string;
  district: string;
  ministry: string;
  areaHa: number;
  /** An estimated lot (D25). */
  estimated: boolean;
  /** Added in the app (ticket 39), not seeded. */
  addedInApp: boolean;
  /** The version Restore must name. */
  version: number;
  /** For an archived parcel, when it was archived and by whom; otherwise its last change. Nulls if not recorded. */
  changedAt: string | null;
  changedBy: string | null;
}

/** Active parcels, or archived ones (`show` = "archived"), ordered by ID. */
export async function getParcelList(show: "active" | "archived"): Promise<ParcelListItem[]> {
  const archived = show === "archived";
  const rows = await query<{
    id: string;
    state: string;
    district: string;
    ministry: string;
    area_ha: number;
    estimated: boolean;
    added_in_app: boolean;
    version: number;
    changed_at: Date | null;
    changed_by: string | null;
  }>(
    `SELECT p.id, p.state, p.district, p.ministry, p.area_ha::float8 AS area_ha,
            p.estimate_of IS NOT NULL AS estimated, p.created_by IS NOT NULL AS added_in_app, p.version,
            CASE WHEN $1 THEN p.archived_at ELSE p.updated_at END AS changed_at,
            u.name AS changed_by
       FROM parcels p
       LEFT JOIN users u ON u.id = CASE WHEN $1 THEN p.archived_by ELSE p.updated_by END
      WHERE (p.archived_at IS NOT NULL) = $1
      ORDER BY p.id COLLATE "C"`,
    [archived],
  );
  return rows.map((r) => ({
    id: r.id,
    state: r.state,
    district: r.district,
    ministry: r.ministry,
    areaHa: r.area_ha,
    estimated: r.estimated,
    addedInApp: r.added_in_app,
    version: r.version,
    changedAt: r.changed_at?.toISOString() ?? null,
    changedBy: r.changed_by,
  }));
}
