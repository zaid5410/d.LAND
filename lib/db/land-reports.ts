import "server-only";
import type { DocumentKind } from "../documents";
import {
  applyLandReport,
  isLandReport,
  landReportSummary,
  malaysianToday,
  NOTHING_REPORTED,
  reportStatus,
  validateLandReport,
  type CitableDocument,
  type StoredLandReport,
  type UndoEntry,
} from "../land-report";
import { sameParcel, validateParcelEdit } from "../parcel-edit";
import { isLookupId, withTransaction, type Queryable } from "./client";
import { EDIT_CONFLICT_MESSAGE, lockParcel, writeParcel, type EditErrors } from "./parcel-edits";

// Land reports (ticket 43; ARCHITECTURE.md §10.9, D29).
//
// Submitting a report is a parcel edit: in ONE transaction it locks the parcel
// row, checks the version, reads the documents the report may cite, checks
// the report (lib/land-report.ts), builds the edited parcel, checks it with
// the edit rules, and writes it through the parcel writer as one `report`
// change log entry. Then it adds the `land_reports` row naming that entry.
// Nothing is ever written partly. Undo is the parcel's own Undo: the report
// row is never changed, and reads as undone from the `undo` entry that names
// its entry.

export type LandReportOutcome =
  | { ok: true; version: number; entryId: string; reportId: string }
  /** The form failed validation, or would change nothing. Field-level messages; nothing was written. */
  | { ok: false; reason: "invalid"; errors: EditErrors }
  /** The parcel moved on since the page loaded. Nothing was written. */
  | { ok: false; reason: "conflict"; message: string }
  | { ok: false; reason: "not_found" };

const conflict = { ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE } as const;

/** The version a form sent, if it is one the column could hold. */
function sentVersion(input: unknown): number | null {
  if (typeof input !== "object" || input === null) return null;
  const version = (input as { version?: unknown }).version;
  return typeof version === "number" && Number.isSafeInteger(version) && version >= 0 ? version : null;
}

/**
 * The document versions a report on this parcel may cite: every version of
 * each of its active documents, newest first. The caller holds the parcel row
 * lock, which a document change waits for (lib/db/documents.ts).
 */
async function readCitable(client: Queryable, parcelId: string): Promise<CitableDocument[]> {
  const { rows } = await client.query(
    `SELECT d.id::text AS id, d.title, d.kind, array_agg(v.version ORDER BY v.version DESC) AS versions
       FROM documents d JOIN document_versions v ON v.document_id = d.id
      WHERE d.parcel_id = $1 AND d.archived_at IS NULL
      GROUP BY d.id
      ORDER BY min(d.created_at), d.id`,
    [parcelId],
  );
  return (rows as { id: string; title: string; kind: DocumentKind; versions: number[] }[]).map((r) => ({
    id: r.id,
    title: r.title,
    kind: r.kind,
    versions: r.versions,
  }));
}

/**
 * Submits a land report on parcel `parcelId` (ticket 43). `input` is the
 * untrusted form (LandReportInput), validated here against the parcel and its
 * documents as stored. `userId` is the signed-in administrator.
 */
export async function submitLandReport(parcelId: unknown, input: unknown, userId: string): Promise<LandReportOutcome> {
  if (!isLookupId(parcelId)) return { ok: false, reason: "not_found" };
  return withTransaction(async (client) => {
    const locked = await lockParcel(client, parcelId);
    if (!locked) return { ok: false, reason: "not_found" };
    const { parcel, version } = locked;
    // A stale form may name options or documents that are gone: say so first.
    const sent = sentVersion(input);
    if (sent !== null && sent !== version) return conflict;

    const citable = await readCitable(client, parcelId);
    const checked = validateLandReport(input, parcel, citable, malaysianToday());
    if (!checked.ok) return { ok: false, reason: "invalid", errors: checked.errors };
    const { report } = checked.data;

    const edit = validateParcelEdit(parcel, applyLandReport(parcel, report));
    if (!edit.ok) return { ok: false, reason: "invalid", errors: { form: edit.errors.join(" ") } };
    if (sameParcel(parcel, edit.data)) return { ok: false, reason: "invalid", errors: { form: NOTHING_REPORTED } };

    const written = await writeParcel(client, parcel, edit.data, version, userId, "report", landReportSummary(report));
    if (!written) return conflict;
    const { rows } = await client.query(
      `INSERT INTO land_reports (parcel_id, change_log_id, report, submitted_by)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING id::text AS id`,
      [parcelId, written.entryId, JSON.stringify(report), userId],
    );
    return { ok: true, ...written, reportId: (rows[0] as { id: string }).id };
  });
}

/** How many earlier reports the report page lists. */
export const REPORTS_LIMIT = 50;

/**
 * A parcel's reports, newest first (at most REPORTS_LIMIT), each with whether
 * it is still in effect, read in one snapshot. Empty for a missing or
 * archived parcel. A stored report of the wrong shape throws: it is a bug.
 */
export async function getLandReports(parcelId: string): Promise<StoredLandReport[]> {
  if (!isLookupId(parcelId)) return [];
  return withTransaction(async (client) => {
    const reports = await client.query(
      `SELECT r.id::text AS id, r.change_log_id::text AS entry_id, r.report, u.name AS submitted_by, r.submitted_at
         FROM land_reports r
         JOIN parcels p ON p.id = r.parcel_id AND p.archived_at IS NULL
         LEFT JOIN users u ON u.id = r.submitted_by
        WHERE r.parcel_id = $1
        ORDER BY r.submitted_at DESC, r.change_log_id DESC
        LIMIT $2`,
      [parcelId, REPORTS_LIMIT],
    );
    if (reports.rows.length === 0) return [];
    const undos = await client.query(
      `SELECT c.id::text AS id, c.undoes::text AS undoes, u.name AS changed_by, c.changed_at
         FROM change_log c LEFT JOIN users u ON u.id = c.changed_by
        WHERE c.entity = 'parcel' AND c.entity_id = $1 AND c.event = 'undo'`,
      [parcelId],
    );
    const undoEntries: UndoEntry[] = (undos.rows as { id: string; undoes: string; changed_by: string | null; changed_at: Date }[]).map((u) => ({
      id: u.id,
      undoes: u.undoes,
      changedBy: u.changed_by,
      changedAt: u.changed_at.toISOString(),
    }));
    return (reports.rows as { id: string; entry_id: string; report: unknown; submitted_by: string | null; submitted_at: Date }[]).map((r) => {
      if (!isLandReport(r.report)) throw new Error(`Land report ${r.id} is not in the stored shape.`);
      return {
        id: r.id,
        entryId: r.entry_id,
        report: r.report,
        submittedBy: r.submitted_by,
        submittedAt: r.submitted_at.toISOString(),
        status: reportStatus(r.entry_id, undoEntries),
      };
    });
  }, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
}

/** The document versions a report on this parcel may cite now, for the form. Empty for a missing or archived parcel. */
export async function getCitableDocuments(parcelId: string): Promise<CitableDocument[]> {
  if (!isLookupId(parcelId)) return [];
  return withTransaction(async (client) => {
    const { rows } = await client.query("SELECT 1 FROM parcels WHERE id = $1 AND archived_at IS NULL", [parcelId]);
    return rows.length === 0 ? [] : readCitable(client, parcelId);
  }, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
}
