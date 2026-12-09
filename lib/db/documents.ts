import "server-only";
import { createHash } from "node:crypto";
import {
  documentSummary,
  isDocumentId,
  MAX_DOCUMENTS_PER_PARCEL,
  MAX_VERSIONS_PER_DOCUMENT,
  parseVersion,
  validateDocumentUpload,
  type DocumentEvent,
  type DocumentKind,
  type DocumentMediaType,
  type DocumentSnapshot,
  type DocumentUploadErrors,
} from "../documents";
import { isLookupId, query, withTransaction, type Queryable } from "./client";

// Documents on a parcel (ticket 42; ARCHITECTURE.md §9.2, §10.9, D29).
//
// The same pattern as the parcel write path (lib/db/parcel-edits.ts): each
// change runs in ONE transaction that locks what it changes, checks
// everything that can refuse, and only then writes, with one `change_log`
// entry (entity `document`). A refusal writes nothing.
//
// Every change first locks the parcel row FOR SHARE, so it waits for an
// archive of the parcel (which locks it FOR UPDATE) and an archived or
// missing parcel is not found, as on every screen. The file's type is checked
// again here from its bytes (lib/documents.ts), and its SHA-256 is worked out
// here, never taken from the browser. Versions are never changed or deleted:
// the app role cannot (§16).

export const DOCUMENT_CONFLICT_MESSAGE =
  "A new version of this document was uploaded by someone else. Reload to see the latest version.";
export const TOO_MANY_DOCUMENTS_MESSAGE = `This parcel has ${MAX_DOCUMENTS_PER_PARCEL} documents, the most allowed; archived documents count too.`;
export const TOO_MANY_VERSIONS_MESSAGE = `This document has ${MAX_VERSIONS_PER_DOCUMENT} versions, the most allowed.`;
export const DOCUMENT_ARCHIVED_MESSAGE = "This document is archived. Restore it before uploading a new version.";
export const DOCUMENT_ALREADY_ARCHIVED_MESSAGE = "This document is already archived.";
export const DOCUMENT_NOT_ARCHIVED_MESSAGE = "This document is not archived, so there is nothing to restore.";

export type DocumentOutcome =
  | { ok: true; documentId: string; version: number; entryId: string }
  /** The upload failed the checks. Field-level messages; nothing was written. */
  | { ok: false; reason: "invalid"; errors: DocumentUploadErrors }
  /** The document moved on since the page loaded. Nothing was written. */
  | { ok: false; reason: "conflict"; message: string }
  /** The change is not allowed (a limit, or the document's archive state). Nothing was written. */
  | { ok: false; reason: "refused"; message: string }
  /** No such parcel or document, or its parcel is archived. */
  | { ok: false; reason: "not_found" };

/** An upload as the Server Action hands it on: the form's fields and the whole file. All untrusted. */
export interface DocumentFileInput {
  title?: unknown;
  kind?: unknown;
  sample: unknown;
  filename: unknown;
  bytes: Uint8Array | null;
}

const notFound: DocumentOutcome = { ok: false, reason: "not_found" };

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Locks the parcel row against an archive until the transaction ends. False if it is missing or archived. */
async function lockActiveParcel(client: Queryable, parcelId: string): Promise<boolean> {
  const { rows } = await client.query("SELECT archived_at IS NULL AS active FROM parcels WHERE id = $1 FOR SHARE", [parcelId]);
  return (rows[0] as { active: boolean } | undefined)?.active === true;
}

interface LockedDocument {
  parcelId: string;
  archived: boolean;
  latest: number;
}

/**
 * Locks the document's parcel (FOR SHARE) and then the document (FOR UPDATE),
 * always in that order, and reads its latest version. Null if there is no
 * such document or its parcel is archived.
 */
async function lockDocument(client: Queryable, documentId: string): Promise<LockedDocument | null> {
  const owner = await client.query("SELECT parcel_id FROM documents WHERE id = $1", [documentId]);
  const parcelId = (owner.rows[0] as { parcel_id: string } | undefined)?.parcel_id;
  // A document never moves to another parcel, so the parcel read above is the one to lock.
  if (parcelId === undefined || !(await lockActiveParcel(client, parcelId))) return null;
  const { rows } = await client.query(
    `SELECT d.archived_at IS NOT NULL AS archived,
            (SELECT max(v.version) FROM document_versions v WHERE v.document_id = d.id) AS latest
       FROM documents d WHERE d.id = $1 FOR UPDATE`,
    [documentId],
  );
  const row = rows[0] as { archived: boolean; latest: number | null } | undefined;
  if (!row || row.latest === null) return null;
  return { parcelId, archived: row.archived, latest: row.latest };
}

/** The document and its latest version, as a change log entry holds it. */
async function readSnapshot(client: Queryable, documentId: string): Promise<DocumentSnapshot> {
  const { rows } = await client.query(
    `SELECT d.id::text AS id, d.parcel_id, d.title, d.kind, d.archived_at IS NOT NULL AS archived,
            v.version, v.filename, v.media_type, v.size_bytes, v.sha256
       FROM documents d
       JOIN document_versions v ON v.document_id = d.id
      WHERE d.id = $1
      ORDER BY v.version DESC LIMIT 1`,
    [documentId],
  );
  const r = rows[0] as
    | {
        id: string;
        parcel_id: string;
        title: string;
        kind: DocumentKind;
        archived: boolean;
        version: number;
        filename: string;
        media_type: DocumentMediaType;
        size_bytes: number;
        sha256: string;
      }
    | undefined;
  if (!r) throw new Error(`document ${documentId} has no version`);
  return {
    id: r.id,
    parcelId: r.parcel_id,
    title: r.title,
    kind: r.kind,
    archived: r.archived,
    version: r.version,
    filename: r.filename,
    mediaType: r.media_type,
    sizeBytes: r.size_bytes,
    sha256: r.sha256,
  };
}

async function logEntry(
  client: Queryable,
  event: DocumentEvent,
  before: DocumentSnapshot | null,
  after: DocumentSnapshot,
  userId: string,
): Promise<string> {
  const { rows } = await client.query(
    `INSERT INTO change_log (entity, entity_id, event, before, after, summary, changed_by)
     VALUES ('document', $1, $2, $3::jsonb, $4::jsonb, $5, $6)
     RETURNING id::text AS id`,
    [after.id, event, before === null ? null : JSON.stringify(before), JSON.stringify(after), documentSummary(event, before, after), userId],
  );
  return (rows[0] as { id: string }).id;
}

async function insertVersion(
  client: Queryable,
  documentId: string,
  version: number,
  filename: string,
  mediaType: DocumentMediaType,
  bytes: Uint8Array,
  userId: string,
): Promise<void> {
  await client.query(
    `INSERT INTO document_versions (document_id, version, filename, media_type, size_bytes, sha256, content, sample, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8)`,
    [documentId, version, filename, mediaType, bytes.byteLength, sha256(bytes), Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), userId],
  );
}

function check(input: DocumentFileInput, mode: "document" | "version") {
  const bytes = input.bytes;
  return validateDocumentUpload(
    {
      title: input.title,
      kind: input.kind,
      sample: input.sample,
      filename: input.filename,
      size: bytes === null ? null : bytes.byteLength,
      head: bytes,
    },
    mode,
  );
}

/**
 * Uploads a new document to a parcel (ticket 42): its title, kind and first
 * version. Refused past MAX_DOCUMENTS_PER_PARCEL documents (archived ones
 * count). Every argument but `userId` is untrusted.
 */
export async function uploadDocument(parcelId: unknown, input: DocumentFileInput, userId: string): Promise<DocumentOutcome> {
  if (!isLookupId(parcelId)) return notFound;
  const checked = check(input, "document");
  if (!checked.ok) return { ok: false, reason: "invalid", errors: checked.errors };
  const upload = checked.value;
  const bytes = input.bytes as Uint8Array;
  return withTransaction(async (client): Promise<DocumentOutcome> => {
    if (!(await lockActiveParcel(client, parcelId))) return notFound;
    // Two uploads to one parcel at once must not both take the last place.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`dland.documents.${parcelId}`]);
    const count = await client.query("SELECT count(*)::int AS n FROM documents WHERE parcel_id = $1", [parcelId]);
    if ((count.rows[0] as { n: number }).n >= MAX_DOCUMENTS_PER_PARCEL) {
      return { ok: false, reason: "refused", message: TOO_MANY_DOCUMENTS_MESSAGE };
    }
    const inserted = await client.query(
      "INSERT INTO documents (parcel_id, title, kind, created_by) VALUES ($1, $2, $3, $4) RETURNING id::text AS id",
      [parcelId, upload.title, upload.kind, userId],
    );
    const documentId = (inserted.rows[0] as { id: string }).id;
    await insertVersion(client, documentId, 1, upload.filename, upload.mediaType, bytes, userId);
    const after = await readSnapshot(client, documentId);
    const entryId = await logEntry(client, "upload", null, after, userId);
    return { ok: true, documentId, version: 1, entryId };
  });
}

/**
 * Uploads a new version of a document. `currentVersion` is the version the
 * page showed as the latest: if another has been uploaded since, it is a
 * conflict. Refused for an archived document and past
 * MAX_VERSIONS_PER_DOCUMENT versions. Earlier versions are kept unchanged.
 */
export async function uploadDocumentVersion(
  documentId: unknown,
  input: DocumentFileInput,
  currentVersion: unknown,
  userId: string,
): Promise<DocumentOutcome> {
  if (!isDocumentId(documentId)) return notFound;
  const expected = parseVersion(currentVersion);
  const checked = check(input, "version");
  if (!checked.ok) return { ok: false, reason: "invalid", errors: checked.errors };
  const upload = checked.value;
  const bytes = input.bytes as Uint8Array;
  return withTransaction(async (client): Promise<DocumentOutcome> => {
    const locked = await lockDocument(client, documentId);
    if (!locked) return notFound;
    if (locked.archived) return { ok: false, reason: "refused", message: DOCUMENT_ARCHIVED_MESSAGE };
    if (expected === null || expected !== locked.latest) return { ok: false, reason: "conflict", message: DOCUMENT_CONFLICT_MESSAGE };
    if (locked.latest >= MAX_VERSIONS_PER_DOCUMENT) return { ok: false, reason: "refused", message: TOO_MANY_VERSIONS_MESSAGE };
    const before = await readSnapshot(client, documentId);
    const version = locked.latest + 1;
    await insertVersion(client, documentId, version, upload.filename, upload.mediaType, bytes, userId);
    const after = await readSnapshot(client, documentId);
    const entryId = await logEntry(client, "upload", before, after, userId);
    return { ok: true, documentId, version, entryId };
  });
}

async function setArchived(documentId: unknown, archive: boolean, userId: string): Promise<DocumentOutcome> {
  if (!isDocumentId(documentId)) return notFound;
  return withTransaction(async (client): Promise<DocumentOutcome> => {
    const locked = await lockDocument(client, documentId);
    if (!locked) return notFound;
    if (archive && locked.archived) return { ok: false, reason: "refused", message: DOCUMENT_ALREADY_ARCHIVED_MESSAGE };
    if (!archive && !locked.archived) return { ok: false, reason: "refused", message: DOCUMENT_NOT_ARCHIVED_MESSAGE };
    const before = await readSnapshot(client, documentId);
    await client.query(
      archive
        ? "UPDATE documents SET archived_at = now(), archived_by = $2 WHERE id = $1"
        : "UPDATE documents SET archived_at = NULL, archived_by = NULL WHERE id = $1",
      archive ? [documentId, userId] : [documentId],
    );
    const after = await readSnapshot(client, documentId);
    const entryId = await logEntry(client, archive ? "archive" : "restore", before, after, userId);
    return { ok: true, documentId, version: after.version, entryId };
  });
}

/**
 * Archives a document: it moves under "Archived documents", can still be
 * downloaded, and takes no new version until restored. Nothing is deleted.
 */
export function archiveDocument(documentId: unknown, userId: string): Promise<DocumentOutcome> {
  return setArchived(documentId, true, userId);
}

/** Restores an archived document to the parcel's list. */
export function restoreDocument(documentId: unknown, userId: string): Promise<DocumentOutcome> {
  return setArchived(documentId, false, userId);
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** One stored version of a document, without its content. */
export interface DocumentVersionInfo {
  version: number;
  filename: string;
  mediaType: DocumentMediaType;
  sizeBytes: number;
  sha256: string;
  /** The uploader's name, or null if not recorded (a deleted account). */
  uploadedBy: string | null;
  /** ISO timestamp. */
  uploadedAt: string;
}

export interface ParcelDocument {
  id: string;
  title: string;
  kind: DocumentKind;
  /** ISO timestamp, or null if it is not archived. */
  archivedAt: string | null;
  archivedBy: string | null;
  /** Newest first: the first is the current version. Never empty. */
  versions: DocumentVersionInfo[];
}

export interface ParcelDocuments {
  /** Active documents, in the order they were added. */
  active: ParcelDocument[];
  /** Archived documents, most recently archived first. */
  archived: ParcelDocument[];
  /** Every document on the parcel, archived ones included: what counts toward the limit. */
  total: number;
}

/**
 * A parcel's documents, with every version's details but never the content,
 * read in one snapshot. Empty for a missing or archived parcel.
 */
export async function getParcelDocuments(parcelId: string): Promise<ParcelDocuments> {
  const empty: ParcelDocuments = { active: [], archived: [], total: 0 };
  if (!isLookupId(parcelId)) return empty;
  return withTransaction(async (client) => {
    const docs = await client.query(
      `SELECT d.id::text AS id, d.title, d.kind, d.archived_at, u.name AS archived_by
         FROM documents d
         JOIN parcels p ON p.id = d.parcel_id AND p.archived_at IS NULL
         LEFT JOIN users u ON u.id = d.archived_by
        WHERE d.parcel_id = $1
        ORDER BY d.created_at, d.id`,
      [parcelId],
    );
    if (docs.rows.length === 0) return empty;
    const versions = await client.query(
      `SELECT v.document_id::text AS document_id, v.version, v.filename, v.media_type, v.size_bytes, v.sha256,
              u.name AS uploaded_by, v.uploaded_at
         FROM document_versions v
         JOIN documents d ON d.id = v.document_id
         LEFT JOIN users u ON u.id = v.uploaded_by
        WHERE d.parcel_id = $1
        ORDER BY v.version DESC`,
      [parcelId],
    );
    const byDocument = new Map<string, DocumentVersionInfo[]>();
    for (const v of versions.rows as {
      document_id: string;
      version: number;
      filename: string;
      media_type: DocumentMediaType;
      size_bytes: number;
      sha256: string;
      uploaded_by: string | null;
      uploaded_at: Date;
    }[]) {
      const list = byDocument.get(v.document_id) ?? [];
      list.push({
        version: v.version,
        filename: v.filename,
        mediaType: v.media_type,
        sizeBytes: v.size_bytes,
        sha256: v.sha256,
        uploadedBy: v.uploaded_by,
        uploadedAt: v.uploaded_at.toISOString(),
      });
      byDocument.set(v.document_id, list);
    }
    const all = (docs.rows as { id: string; title: string; kind: DocumentKind; archived_at: Date | null; archived_by: string | null }[])
      .map(
        (d): ParcelDocument => ({
          id: d.id,
          title: d.title,
          kind: d.kind,
          archivedAt: d.archived_at?.toISOString() ?? null,
          archivedBy: d.archived_at === null ? null : d.archived_by,
          versions: byDocument.get(d.id) ?? [],
        }),
      )
      .filter((d) => d.versions.length > 0);
    return {
      active: all.filter((d) => d.archivedAt === null),
      archived: all.filter((d) => d.archivedAt !== null).sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? "")),
      total: docs.rows.length,
    };
  }, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
}

export interface DocumentDownload {
  filename: string;
  mediaType: DocumentMediaType;
  sizeBytes: number;
  sha256: string;
  content: Uint8Array;
}

/**
 * One version's file, for the download route, or null if there is no such
 * version or its parcel is archived (its pages are not found for everyone).
 * An archived document can still be downloaded.
 */
export async function getDocumentDownload(documentId: unknown, version: unknown): Promise<DocumentDownload | null> {
  const wanted = parseVersion(version);
  if (!isDocumentId(documentId) || wanted === null) return null;
  const rows = await query<{ filename: string; media_type: DocumentMediaType; size_bytes: number; sha256: string; content: Buffer }>(
    `SELECT v.filename, v.media_type, v.size_bytes, v.sha256, v.content
       FROM document_versions v
       JOIN documents d ON d.id = v.document_id
       JOIN parcels p ON p.id = d.parcel_id AND p.archived_at IS NULL
      WHERE v.document_id = $1 AND v.version = $2`,
    [documentId, wanted],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    filename: row.filename,
    mediaType: row.media_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    content: new Uint8Array(row.content.buffer, row.content.byteOffset, row.content.byteLength),
  };
}
