import "server-only";
import { shareArea } from "../estimates";
import {
  checkFigureEdit,
  FIGURE_IDS,
  figureChangeSummary,
  isFigureId,
  rowHectares,
  type FigureEditErrors,
  type FigureId,
  type FigureRow,
} from "../figures";
import type { Parcel } from "../types";
import { validateParcels } from "../validation";
import { checkWording, defaultSiteText, isSiteTextKey, SITE_TEXT_KEYS, type SiteTextKey, type SiteTextValues } from "../wording";
import { query, withTransaction, type Queryable } from "./client";
import { ParcelDataError, readParcelIn } from "./parcels";

// Editing the learning figures and the site's wording (ticket 40;
// ARCHITECTURE.md §9.2, §10.8, D28).
//
// The same pattern as the parcel write path (lib/db/parcel-edits.ts): each
// change runs in ONE transaction that locks what it changes, checks the
// version the form was loaded from, runs the same pure checks the form runs
// (lib/wording.ts, lib/figures.ts), and only then writes, with one
// `change_log` entry holding the whole value before and after. Every check
// that can refuse runs before the first write, so a refusal writes nothing.
//
// A figure save also re-shares each changed row's area among that row's
// estimated lots (D25), by the ticket 36 rule (shareArea), archived lots
// included, so a row's lots always add up to it. Each lot whose area changes
// gets its own parcel `update` entry. A row's number of lots never changes
// here: that would add or remove parcels.

export const CONTENT_CONFLICT_MESSAGE = "This was changed by someone else. Reload to see the latest version.";
export const CONTENT_UNDO_NOT_LATEST_MESSAGE =
  "Only the latest change can be undone, and this one is no longer the latest. Reload to see the history.";
export const TEXT_NOTHING_CHANGED = "Nothing to save: the text is unchanged.";
export const LOTS_DO_NOT_MATCH_MESSAGE =
  "The estimated lots no longer match this figure's lot counts, so its areas cannot be shared among them. The data needs a reviewed fix.";

export type ContentEditOutcome =
  | { ok: true; version: number; entryId: string }
  /** The input failed the checks, or would change nothing. Field-level messages; nothing was written. */
  | { ok: false; reason: "invalid"; errors: FigureEditErrors }
  /** The value or its history moved on since the page loaded. Nothing was written. */
  | { ok: false; reason: "conflict"; message: string }
  /** The change is not allowed. Nothing was written. */
  | { ok: false; reason: "refused"; message: string }
  | { ok: false; reason: "not_found" };

type Refusal = Exclude<ContentEditOutcome, { ok: true }>;

const conflict: Refusal = { ok: false, reason: "conflict", message: CONTENT_CONFLICT_MESSAGE };

/** `version` columns are Postgres integers. */
const MAX_VERSION = 2_147_483_647;

function isVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_VERSION;
}

/** A change log entry ID, as the page sends it back: the digits of a positive bigint. */
function entryIdOf(value: unknown): string | null {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/.test(value)) return null;
  return BigInt(value) <= 9_223_372_036_854_775_807n ? value : null;
}

async function logEntry(
  client: Queryable,
  entity: "figure" | "site_text" | "parcel",
  entityId: string,
  event: "update" | "undo",
  before: unknown,
  after: unknown,
  summary: string,
  userId: string,
  undoes: string | null = null,
): Promise<string> {
  const { rows } = await client.query(
    `INSERT INTO change_log (entity, entity_id, event, before, after, summary, undoes, changed_by)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8)
     RETURNING id::text AS id`,
    [entity, entityId, event, JSON.stringify(before), JSON.stringify(after), summary, undoes, userId],
  );
  return (rows[0] as { id: string }).id;
}

interface LatestEntry {
  id: string;
  before: unknown;
  after: unknown;
}

/** The latest entry. Ordered by the bigint column, not the text `id` it is selected as ("10" < "9" as text). */
async function latestEntry(client: Queryable, entity: "figure" | "site_text", entityId: string): Promise<LatestEntry | null> {
  const { rows } = await client.query(
    `SELECT id::text AS id, before, after FROM change_log
      WHERE entity = $1 AND entity_id = $2
      ORDER BY change_log.id DESC LIMIT 1`,
    [entity, entityId],
  );
  return (rows[0] as LatestEntry | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Site text
// ---------------------------------------------------------------------------

/** One text as stored: its value (the default if it has no row) and its version (0 if none). */
interface LockedText {
  value: string;
  version: number;
}

/**
 * Locks the key until the transaction ends and reads it. A key with no row
 * yet has nothing to lock, so a transaction-scoped advisory lock on the key
 * makes two first saves wait for each other.
 */
async function lockText(client: Queryable, key: SiteTextKey): Promise<LockedText> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`dland.site_text.${key}`]);
  const { rows } = await client.query("SELECT value, version FROM site_text WHERE key = $1 FOR UPDATE", [key]);
  const row = rows[0] as LockedText | undefined;
  return row ?? { value: defaultSiteText()[key], version: 0 };
}

/** Writes `value` over the locked text at `fromVersion`, with 1 added to the version. */
async function writeText(client: Queryable, key: SiteTextKey, value: string, fromVersion: number, userId: string): Promise<number> {
  const { rows } = await client.query(
    `INSERT INTO site_text (key, value, version, updated_by, updated_at)
     VALUES ($1, $2, $3 + 1, $4, now())
     ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, version = site_text.version + 1, updated_by = EXCLUDED.updated_by, updated_at = now()
       WHERE site_text.version = $3
     RETURNING version`,
    [key, value, fromVersion, userId],
  );
  const written = rows[0] as { version: number } | undefined;
  // The row is locked above, so its version cannot have moved; this is a second check.
  if (!written) throw new Error(`site_text ${key} changed while locked`);
  return written.version;
}

function shorten(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, " ");
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/**
 * Saves the text for `key` (ticket 40): runs the wording checks, then writes
 * it with one `update` entry. `text` and `version` are untrusted; `version`
 * is the version the form was loaded from (0 for a key never changed).
 */
export async function saveSiteText(key: unknown, text: unknown, version: unknown, userId: string): Promise<ContentEditOutcome> {
  if (!isSiteTextKey(key)) return { ok: false, reason: "not_found" };
  if (!isVersion(version)) return conflict;
  return withTransaction(async (client): Promise<ContentEditOutcome> => {
    const locked = await lockText(client, key);
    if (locked.version !== version) return conflict;
    const checked = checkWording(key, text);
    if (!checked.ok) return { ok: false, reason: "invalid", errors: { text: checked.reason } };
    if (checked.value === locked.value) return { ok: false, reason: "invalid", errors: { text: TEXT_NOTHING_CHANGED } };
    const next = await writeText(client, key, checked.value, locked.version, userId);
    const summary = `Text changed to “${shorten(checked.value)}”`;
    const entryId = await logEntry(client, "site_text", key, "update", { value: locked.value }, { value: checked.value }, summary, userId);
    return { ok: true, version: next, entryId };
  });
}

/** The `{ value }` a text entry holds, or null if it is not one. */
function textOf(snapshot: unknown): string | null {
  const value = (snapshot as { value?: unknown } | null)?.value;
  return typeof value === "string" ? value : null;
}

/**
 * Undoes the latest change to the text for `key`: writes the entry's
 * `before` as a new `undo` entry that names it. Refused if `entryId` is no
 * longer the key's latest entry, or the text no longer matches its `after`.
 */
export async function undoSiteText(key: unknown, entryId: unknown, userId: string): Promise<ContentEditOutcome> {
  if (!isSiteTextKey(key)) return { ok: false, reason: "not_found" };
  const wanted = entryIdOf(entryId);
  if (wanted === null) return { ok: false, reason: "conflict", message: CONTENT_UNDO_NOT_LATEST_MESSAGE };
  return withTransaction(async (client): Promise<ContentEditOutcome> => {
    const locked = await lockText(client, key);
    const latest = await latestEntry(client, "site_text", key);
    if (!latest || latest.id !== wanted) return { ok: false, reason: "conflict", message: CONTENT_UNDO_NOT_LATEST_MESSAGE };
    const after = textOf(latest.after);
    const before = textOf(latest.before);
    if (after !== locked.value || before === null) {
      return { ok: false, reason: "refused", message: "The text no longer matches this change, so it cannot be undone." };
    }
    // The earlier text passed the checks when it was saved, or is the default; check it again all the same.
    const checked = checkWording(key, before);
    if (!checked.ok) return { ok: false, reason: "refused", message: `This change cannot be undone: ${checked.reason}` };
    const next = await writeText(client, key, checked.value, locked.version, userId);
    const summary = `Undid change ${latest.id}: text back to “${shorten(checked.value)}”`;
    const id = await logEntry(client, "site_text", key, "undo", { value: locked.value }, { value: checked.value }, summary, userId, latest.id);
    return { ok: true, version: next, entryId: id };
  });
}

// ---------------------------------------------------------------------------
// Learning figures
// ---------------------------------------------------------------------------

interface StoredFigureRow extends FigureRow {
  version: number;
}

/** A figure's version: the sum of its rows' versions, which every save and undo raises. */
function figureVersion(rows: readonly StoredFigureRow[]): number {
  return rows.reduce((sum, r) => sum + r.version, 0);
}

const plainRows = (rows: readonly FigureRow[]): FigureRow[] => rows.map(({ key, lots, area }) => ({ key, lots, area }));

async function readFigureRows(client: Queryable, figure: FigureId, lock: boolean): Promise<StoredFigureRow[]> {
  const { rows } = await client.query(
    `SELECT key, lots, area::float8 AS area, version FROM learning_figure_rows
      WHERE figure = $1 ORDER BY key COLLATE "C"${lock ? " FOR UPDATE" : ""}`,
    [figure],
  );
  return rows as StoredFigureRow[];
}

/** The estimated lots behind one figure row, archived ones included, locked. */
async function lockRowLots(client: Queryable, figure: FigureId, key: string): Promise<string[]> {
  const { rows } = await client.query(
    `SELECT id FROM parcels
      WHERE estimate_of = $1 AND (CASE WHEN $1 = 'kl_idle_figure' THEN ministry ELSE state END) = $2
      ORDER BY id COLLATE "C" FOR UPDATE`,
    [figure, key],
  );
  return (rows as { id: string }[]).map((r) => r.id);
}

const FIGURE_NAMES: Readonly<Record<FigureId, string>> = {
  kl_idle_figure: "the Kuala Lumpur idle-land figure",
  ptp_idle_figure: "the PTP idle-land figure",
};

/**
 * Writes `after` over the locked figure rows `before`, and re-shares each
 * changed row's area among its estimated lots, logging each lot changed and
 * then the figure. Returns null, having written nothing, if a changed row's
 * lots no longer match its lot count.
 */
async function writeFigure(
  client: Queryable,
  figure: FigureId,
  before: readonly StoredFigureRow[],
  after: readonly FigureRow[],
  userId: string,
  event: "update" | "undo",
  summary: string,
  undoes: string | null = null,
): Promise<{ version: number; entryId: string } | null> {
  const changed = after.filter((row) => before.find((b) => b.key === row.key)!.area !== row.area);

  // Every check first: a refusal must write nothing.
  const plans: { row: FigureRow; lots: Parcel[]; shares: { id: string; areaHa: number }[] }[] = [];
  for (const row of changed) {
    const ids = await lockRowLots(client, figure, row.key);
    if (ids.length !== row.lots) return null;
    const lots: Parcel[] = [];
    for (const id of ids) {
      const parcel = await readParcelIn(client, id);
      if (!parcel) return null;
      lots.push(parcel);
    }
    plans.push({ row, lots, shares: shareArea(rowHectares(figure, row.area), ids) });
  }
  for (const { lots, shares } of plans) {
    const drafts = shares.map(({ id, areaHa }) => ({ ...lots.find((p) => p.id === id)!, areaHa }));
    const result = validateParcels(drafts);
    if (!result.ok) throw new ParcelDataError(result.issues);
  }

  for (const row of changed) {
    await client.query(
      "UPDATE learning_figure_rows SET area = $3, version = version + 1 WHERE figure = $1 AND key = $2",
      [figure, row.key, row.area],
    );
  }
  for (const { row, lots, shares } of plans) {
    for (const { id, areaHa } of shares) {
      const lot = lots.find((p) => p.id === id)!;
      if (lot.areaHa === areaHa) continue;
      await client.query(
        `UPDATE parcels SET area_ha = $2, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1`,
        [id, areaHa, userId],
      );
      const lotSummary = `Area ${lot.areaHa} → ${areaHa} ha: re-shared from ${FIGURE_NAMES[figure]} (${row.key} row changed)`;
      await logEntry(client, "parcel", id, "update", lot, { ...lot, areaHa }, lotSummary, userId);
    }
  }
  const entryId = await logEntry(client, "figure", figure, event, plainRows(before), plainRows(after), summary, userId, undoes);
  return { version: figureVersion(before) + changed.length, entryId };
}

/**
 * Saves the figure edit form (ticket 40): each row's area as typed; lots are
 * fixed. `input` is untrusted and checked here against the rows as stored;
 * `version` is the figure's version the form was loaded from.
 */
export async function saveFigure(figure: unknown, input: unknown, version: unknown, userId: string): Promise<ContentEditOutcome> {
  if (!isFigureId(figure)) return { ok: false, reason: "not_found" };
  if (!isVersion(version)) return conflict;
  return withTransaction(async (client): Promise<ContentEditOutcome> => {
    const stored = await readFigureRows(client, figure, true);
    if (stored.length === 0) return { ok: false, reason: "not_found" };
    if (figureVersion(stored) !== version) return conflict;
    const checked = checkFigureEdit(figure, stored, input);
    if (!checked.ok) return { ok: false, reason: "invalid", errors: checked.errors };
    const summary = figureChangeSummary(figure, stored, checked.rows);
    const written = await writeFigure(client, figure, stored, checked.rows, userId, "update", summary);
    return written ? { ok: true, ...written } : { ok: false, reason: "refused", message: LOTS_DO_NOT_MATCH_MESSAGE };
  });
}

/** The rows a figure entry holds, or null if it is not a figure's rows. */
function rowsOf(snapshot: unknown): FigureRow[] | null {
  if (!Array.isArray(snapshot)) return null;
  const rows: FigureRow[] = [];
  for (const item of snapshot as unknown[]) {
    const { key, lots, area } = (item ?? {}) as Partial<FigureRow>;
    if (typeof key !== "string" || typeof lots !== "number" || typeof area !== "number") return null;
    rows.push({ key, lots, area });
  }
  return rows;
}

const sameRows = (a: readonly FigureRow[], b: readonly FigureRow[]) =>
  a.length === b.length && a.every((r, i) => r.key === b[i]!.key && r.lots === b[i]!.lots && r.area === b[i]!.area);

/**
 * Undoes the latest change to a figure: puts back the entry's `before` areas
 * and re-shares them among the estimated lots again, as a new `undo` entry.
 * Refused if `entryId` is no longer the figure's latest entry, or the rows no
 * longer match its `after`.
 */
export async function undoFigure(figure: unknown, entryId: unknown, userId: string): Promise<ContentEditOutcome> {
  if (!isFigureId(figure)) return { ok: false, reason: "not_found" };
  const wanted = entryIdOf(entryId);
  if (wanted === null) return { ok: false, reason: "conflict", message: CONTENT_UNDO_NOT_LATEST_MESSAGE };
  return withTransaction(async (client): Promise<ContentEditOutcome> => {
    const stored = await readFigureRows(client, figure, true);
    if (stored.length === 0) return { ok: false, reason: "not_found" };
    const latest = await latestEntry(client, "figure", figure);
    if (!latest || latest.id !== wanted) return { ok: false, reason: "conflict", message: CONTENT_UNDO_NOT_LATEST_MESSAGE };
    const after = rowsOf(latest.after);
    const before = rowsOf(latest.before);
    if (!after || !before || !sameRows(after, plainRows(stored))) {
      return { ok: false, reason: "refused", message: "The figure no longer matches this change, so it cannot be undone." };
    }
    // The same checks as a save: the same rows, the same lots, valid areas.
    const places = { kl_idle_figure: 2, ptp_idle_figure: 5 }[figure];
    const input = { rows: before.map((r) => ({ key: r.key, lots: r.lots, area: r.area.toFixed(places).replace(/\.?0+$/, "") })) };
    const checked = checkFigureEdit(figure, stored, input);
    if (!checked.ok) {
      const reason = Object.values(checked.errors).join(" ");
      return { ok: false, reason: "refused", message: `This change cannot be undone: ${reason}` };
    }
    const summary = `Undid change ${latest.id}: ${figureChangeSummary(figure, stored, checked.rows)}`;
    const written = await writeFigure(client, figure, stored, checked.rows, userId, "undo", summary, latest.id);
    return written ? { ok: true, ...written } : { ok: false, reason: "refused", message: LOTS_DO_NOT_MATCH_MESSAGE };
  });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * Every editable text: the stored value, or the default for a key with no
 * row. For the banner, the figure notes and the Method page.
 */
export async function getSiteText(): Promise<SiteTextValues> {
  const rows = await query<{ key: string; value: string }>("SELECT key, value FROM site_text");
  const values: Record<SiteTextKey, string> = { ...defaultSiteText() };
  for (const row of rows) if (isSiteTextKey(row.key)) values[row.key] = row.value;
  return values;
}

/** Both learning figures' rows, in key order. A figure with no rows (an unseeded database) has an empty list. */
export async function getFigureRows(): Promise<Readonly<Record<FigureId, readonly FigureRow[]>>> {
  const rows = await query<{ figure: FigureId; key: string; lots: number; area: number }>(
    `SELECT figure, key, lots, area::float8 AS area FROM learning_figure_rows ORDER BY figure, key COLLATE "C"`,
  );
  const result = Object.fromEntries(FIGURE_IDS.map((f) => [f, [] as FigureRow[]])) as Record<FigureId, FigureRow[]>;
  for (const r of rows) result[r.figure]?.push({ key: r.key, lots: r.lots, area: r.area });
  return result;
}

/** One change log entry, for a text's or figure's history (newest first). */
export interface ContentChange {
  id: string;
  event: "update" | "undo";
  summary: string;
  /** The editor's name, or null if it is not recorded (a deleted account). */
  changedBy: string | null;
  /** ISO timestamp. */
  changedAt: string;
}

/** How many history entries a content form shows. */
export const CONTENT_HISTORY_LIMIT = 50;

interface Meta {
  version: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface ContentForEdit {
  /** The current value (text), or rows (figure). */
  text: string | null;
  rows: readonly FigureRow[] | null;
  /** The version a save must name. */
  version: number;
  /** Who last changed it and when, from its latest history entry; nulls if never changed. */
  updatedBy: string | null;
  updatedAt: string | null;
  history: ContentChange[];
  moreHistory: boolean;
}

async function historyIn(client: Queryable, entity: "figure" | "site_text", entityId: string): Promise<{ history: ContentChange[]; more: boolean }> {
  const { rows } = await client.query(
    `SELECT c.id::text AS id, c.event, c.summary, u.name AS changed_by, c.changed_at
       FROM change_log c LEFT JOIN users u ON u.id = c.changed_by
      WHERE c.entity = $1 AND c.entity_id = $2
      ORDER BY c.id DESC LIMIT $3`,
    [entity, entityId, CONTENT_HISTORY_LIMIT + 1],
  );
  const history = (rows as { id: string; event: "update" | "undo"; summary: string; changed_by: string | null; changed_at: Date }[]).map(
    (e): ContentChange => ({ id: e.id, event: e.event, summary: e.summary, changedBy: e.changed_by, changedAt: e.changed_at.toISOString() }),
  );
  return { history: history.slice(0, CONTENT_HISTORY_LIMIT), more: history.length > CONTENT_HISTORY_LIMIT };
}

/** A text or figure, with its version and history, read in one snapshot. Null for an unknown key or an unseeded figure. */
export async function getContentForEdit(key: string): Promise<ContentForEdit | null> {
  if (!isSiteTextKey(key) && !isFigureId(key)) return null;
  return withTransaction(async (client) => {
    let text: string | null = null;
    let rows: FigureRow[] | null = null;
    let version: number;
    if (isSiteTextKey(key)) {
      const { rows: stored } = await client.query("SELECT value, version FROM site_text WHERE key = $1", [key]);
      const row = stored[0] as { value: string; version: number } | undefined;
      text = row?.value ?? defaultSiteText()[key];
      version = row?.version ?? 0;
    } else {
      const stored = await readFigureRows(client, key, false);
      if (stored.length === 0) return null;
      rows = plainRows(stored);
      version = figureVersion(stored);
    }
    const { history, more } = await historyIn(client, isSiteTextKey(key) ? "site_text" : "figure", key);
    const latest = history[0];
    return {
      text,
      rows,
      version,
      updatedBy: latest?.changedBy ?? null,
      updatedAt: latest?.changedAt ?? null,
      history,
      moreHistory: more,
    };
  }, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
}

/** For the content list: each text's and figure's version and last change. */
export async function getContentList(): Promise<Readonly<Record<SiteTextKey | FigureId, Meta>>> {
  return withTransaction(async (client) => {
    const result = {} as Record<SiteTextKey | FigureId, Meta>;
    const texts = await client.query("SELECT key, version FROM site_text");
    const figures = await client.query("SELECT figure, sum(version)::int AS version FROM learning_figure_rows GROUP BY figure");
    const latest = await client.query(
      `SELECT DISTINCT ON (c.entity_id) c.entity_id, u.name AS changed_by, c.changed_at
         FROM change_log c LEFT JOIN users u ON u.id = c.changed_by
        WHERE c.entity IN ('figure', 'site_text')
        ORDER BY c.entity_id, c.id DESC`,
    );
    const versions = new Map<string, number>([
      ...(texts.rows as { key: string; version: number }[]).map((r): [string, number] => [r.key, r.version]),
      ...(figures.rows as { figure: string; version: number }[]).map((r): [string, number] => [r.figure, r.version]),
    ]);
    const changes = new Map((latest.rows as { entity_id: string; changed_by: string | null; changed_at: Date }[]).map((r) => [r.entity_id, r]));
    for (const key of [...SITE_TEXT_KEYS, ...FIGURE_IDS]) {
      const change = changes.get(key);
      result[key] = { version: versions.get(key) ?? 0, updatedBy: change?.changed_by ?? null, updatedAt: change?.changed_at.toISOString() ?? null };
    }
    return result;
  }, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
}
