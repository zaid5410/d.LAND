import "server-only";
import {
  BY_NONE,
  CHANGES_PAGE_SIZE,
  CHANGES_TIME_ZONE,
  describeActionChange,
  foldFigureLots,
  type ActionEventName,
  type ChangeEditors,
  type ChangeKind,
  type ChangesFilters,
  type ParcelStatus,
  type RecentChange,
} from "../recent-changes";
import { query, withTransaction, type Queryable } from "./client";

// Reading the Recent changes page (ticket 41; ARCHITECTURE.md §10.7).
//
// One list over the two logs, newest first: `change_log` (parcels, figures,
// wording, from ticket 42 documents, and from ticket 43 land reports, a
// parcel entry with the event `report`) and `action_history` (the action
// tracker). Reads only, as
// `dland_app`, which already has SELECT on both logs and on `users`.
//
// A figure save writes one parcel entry per estimated lot it re-shares and
// then the figure entry, in one transaction (ticket 40). With no kind filter
// those lot entries are folded under their figure entry, so they count once,
// with it, toward the page and the total; with the Figures filter they are
// shown under it too; with the Parcels filter they are listed on their own.
// The rule is `foldFigureLots` (lib/recent-changes.ts): an estimated lot's
// parcel entry with the same transaction time and editor as a figure entry.
// The SQL below applies the same rule, so the counts and the page agree.

/**
 * Both logs as one set of rows. `folded` marks an estimated lot's entry that
 * a figure save wrote. `exact` is the time in microseconds, as text.
 */
const ENTRIES = `
  SELECT 0 AS src, c.id,
         -- A land report is a parcel entry, listed as its own kind (ticket 43).
         CASE WHEN c.entity = 'parcel' AND c.event = 'report' THEN 'report' ELSE c.entity END AS kind, c.event, c.entity_id, c.summary,
         NULL::jsonb AS before, NULL::jsonb AS after, c.changed_by, c.changed_at,
         CASE c.entity WHEN 'parcel' THEN c.entity_id WHEN 'document' THEN c.after ->> 'parcelId' END AS parcel_id,
         CASE WHEN c.entity = 'document' THEN c.after ->> 'title' END AS document_title,
         (c.entity = 'parcel' AND (c.after ->> 'estimateOf') IS NOT NULL) AS estimated_lot,
         (c.entity = 'parcel' AND (c.after ->> 'estimateOf') IS NOT NULL AND EXISTS (
            SELECT 1 FROM change_log f
             WHERE f.entity = 'figure' AND f.changed_at = c.changed_at
               AND f.changed_by IS NOT DISTINCT FROM c.changed_by
         )) AS folded
    FROM change_log c
  UNION ALL
  SELECT 1 AS src, a.id, 'action' AS kind, a.event, a.parcel_id AS entity_id, NULL AS summary,
         a.before, a.after, a.changed_by, a.changed_at,
         NULL AS parcel_id, NULL AS document_title,
         false AS estimated_lot, false AS folded
    FROM action_history a`;

/**
 * The filters as SQL. $1 kind (null for all), $2 a user ID, $3 whether only
 * entries with no editor recorded, $4 first day, $5 last day (Malaysian days).
 * With no kind, the lot entries a figure save wrote are folded (left out here).
 */
const WHERE = `
  WHERE ($1::text IS NULL OR e.kind = $1::text)
    AND NOT (e.folded AND $1::text IS NULL)
    AND ($2::uuid IS NULL OR e.changed_by = $2::uuid)
    AND (NOT $3::boolean OR e.changed_by IS NULL)
    AND ($4::date IS NULL OR e.changed_at >= ($4::date)::timestamp AT TIME ZONE '${CHANGES_TIME_ZONE}')
    AND ($5::date IS NULL OR e.changed_at < ($5::date + 1)::timestamp AT TIME ZONE '${CHANGES_TIME_ZONE}')`;

/** The columns the page needs, from `entries e`, with the editor and the parcel's status. */
const COLUMNS = `
  e.src, e.id::text AS id, e.kind, e.event, e.entity_id, e.summary, e.before, e.after,
  e.changed_by::text AS changed_by_id, u.name AS changed_by, e.changed_at,
  (extract(epoch FROM e.changed_at) * 1000000)::bigint::text AS exact,
  e.estimated_lot, e.parcel_id AS entry_parcel_id, e.document_title,
  CASE WHEN e.kind NOT IN ('parcel', 'report', 'document') THEN NULL
       WHEN p.id IS NULL THEN 'missing'
       WHEN p.archived_at IS NOT NULL THEN 'archived'
       ELSE 'active' END AS parcel_status`;

const JOINS = `
  LEFT JOIN users u ON u.id = e.changed_by
  LEFT JOIN parcels p ON p.id = e.parcel_id`;

/** Newest first; within one moment, change_log before the tracker, then the later entry first. Stable for paging. */
const ORDER = `ORDER BY e.changed_at DESC, e.src ASC, e.id DESC`;

interface Row {
  src: 0 | 1;
  id: string;
  kind: ChangeKind;
  event: string;
  entity_id: string | null;
  summary: string | null;
  before: unknown;
  after: unknown;
  changed_by_id: string | null;
  changed_by: string | null;
  changed_at: Date;
  exact: string;
  estimated_lot: boolean;
  entry_parcel_id: string | null;
  document_title: string | null;
  parcel_status: ParcelStatus | null;
}

function toChange(row: Row): RecentChange {
  const action = row.src === 1;
  return {
    key: `${action ? "a" : "c"}${row.id}`,
    kind: row.kind,
    event: row.event,
    entityId: row.entity_id,
    summary: action ? describeActionChange(row.event as ActionEventName, row.before, row.after) : (row.summary ?? ""),
    changedById: row.changed_by_id,
    changedBy: row.changed_by,
    changedAt: row.changed_at.toISOString(),
    changedAtExact: row.exact,
    parcelStatus: row.parcel_status,
    document: row.kind === "document" ? { parcelId: row.entry_parcel_id, title: row.document_title } : null,
    estimatedLot: row.estimated_lot,
    lots: [],
  };
}

function parameters(filters: ChangesFilters): unknown[] {
  const byUser = filters.by !== null && filters.by !== BY_NONE ? filters.by : null;
  return [filters.kind, byUser, filters.by === BY_NONE, filters.from, filters.to];
}

export interface RecentChangesPage {
  /** The page's entries, newest first, with each figure entry's lot entries folded under it. */
  entries: RecentChange[];
  /** How many entries match the filters, a figure entry and its lots counting once (with no kind filter). */
  total: number;
}

/**
 * One page (CHANGES_PAGE_SIZE entries) of the changes that match `filters`,
 * and how many match, read in one snapshot.
 */
export async function getRecentChanges(filters: ChangesFilters): Promise<RecentChangesPage> {
  const values = parameters(filters);
  return withTransaction(async (client) => {
    const counted = await client.query(`WITH entries AS (${ENTRIES}) SELECT count(*)::int AS total FROM entries e ${WHERE}`, values);
    const total = (counted.rows[0] as { total: number }).total;
    const offset = (filters.page - 1) * CHANGES_PAGE_SIZE;
    if (offset >= total) return { entries: [], total };
    const page = await client.query(
      `WITH entries AS (${ENTRIES}) SELECT ${COLUMNS} FROM entries e ${JOINS} ${WHERE} ${ORDER} LIMIT $6 OFFSET $7`,
      [...values, CHANGES_PAGE_SIZE, offset],
    );
    const entries = (page.rows as Row[]).map(toChange);
    const lots = filters.kind === "parcel" ? [] : await lotEntries(client, entries);
    return { entries: foldFigureLots([...entries, ...lots].sort(newestFirst)), total };
  }, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
}

/** The order of ORDER, for entries already read: by exact time, then log, then ID. */
function newestFirst(a: RecentChange, b: RecentChange): number {
  const time = BigInt(b.changedAtExact) - BigInt(a.changedAtExact);
  if (time !== 0n) return time > 0n ? 1 : -1;
  const src = (a.key.startsWith("a") ? 1 : 0) - (b.key.startsWith("a") ? 1 : 0);
  if (src !== 0) return src;
  const id = BigInt(b.key.slice(1)) - BigInt(a.key.slice(1));
  return id === 0n ? 0 : id > 0n ? 1 : -1;
}

/** The estimated-lot entries written with the figure entries on the page (same transaction time and editor). */
async function lotEntries(client: Queryable, entries: readonly RecentChange[]): Promise<RecentChange[]> {
  const figureIds = entries.filter((e) => e.kind === "figure").map((e) => e.key.slice(1));
  if (figureIds.length === 0) return [];
  const { rows } = await client.query(
    `WITH entries AS (${ENTRIES})
     SELECT ${COLUMNS} FROM entries e ${JOINS}
      WHERE e.src = 0 AND e.kind = 'parcel' AND e.estimated_lot
        AND EXISTS (SELECT 1 FROM change_log f
                     WHERE f.id = ANY($1::bigint[]) AND f.changed_at = e.changed_at
                       AND f.changed_by IS NOT DISTINCT FROM e.changed_by)
      ${ORDER}`,
    [figureIds],
  );
  return (rows as Row[]).map(toChange);
}

/**
 * The people for the Person filter, by name, and whether "editor not
 * recorded" is needed. Two people with one name are ordered by email in byte
 * order (COLLATE "C"), so the order does not depend on the database's collation.
 */
export async function getChangeEditors(): Promise<ChangeEditors> {
  const rows = await query<{ id: string; name: string; email: string }>(
    `SELECT u.id::text AS id, u.name, u.email
       FROM users u
      WHERE u.id IN (SELECT changed_by FROM change_log UNION SELECT changed_by FROM action_history)
      ORDER BY u.name, u.email COLLATE "C"`,
  );
  const [unrecorded] = await query<{ any: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM change_log WHERE changed_by IS NULL)
         OR EXISTS (SELECT 1 FROM action_history WHERE changed_by IS NULL) AS any`,
  );
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.name, (counts.get(r.name) ?? 0) + 1);
  return {
    editors: rows.map((r) => ({ id: r.id, label: (counts.get(r.name) ?? 0) > 1 ? `${r.name} (${r.email})` : r.name })),
    unrecorded: unrecorded?.any ?? false,
  };
}
