import { createHash } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import {
  archiveDocument,
  DOCUMENT_ALREADY_ARCHIVED_MESSAGE,
  DOCUMENT_ARCHIVED_MESSAGE,
  DOCUMENT_CONFLICT_MESSAGE,
  DOCUMENT_NOT_ARCHIVED_MESSAGE,
  getDocumentDownload,
  getParcelDocuments,
  restoreDocument,
  TOO_MANY_DOCUMENTS_MESSAGE,
  TOO_MANY_VERSIONS_MESSAGE,
  uploadDocument,
  uploadDocumentVersion,
  type DocumentFileInput,
} from "../../lib/db/documents";
import { archiveParcel } from "../../lib/db/parcel-edits";
import { getRecentChanges } from "../../lib/db/recent-changes";
import { NO_FILTERS } from "../../lib/recent-changes";
import { DOCUMENT_MESSAGES, MAX_DOCUMENT_BYTES } from "../../lib/documents";
import type { Parcel } from "../../lib/types";
import { readFixture, seed, SeedEditsError } from "../../scripts/lib/seed";
import { htmlPage, pngOfSize, tinyJpeg, tinyPdf, tinyPng } from "../helpers/sample-files";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 42: documents on a parcel (ARCHITECTURE.md §9.2, §10.9, §16, D29).
// Runs as a login in `dland_app`, the app role, so the grants in
// 0011_documents.sql (with the C1 checks of 0012_documents_c1.sql) are tested too.

let db: TestDatabase;
let owner: Client;
let app: Client;
let fixture: Parcel[];
let admin: string;

const PARCEL = "DL-SEL-001";
const ESTIMATED = "DL-WPK-041";

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  fixture = (await readFixture()) as Parcel[];
  await seed(owner, fixture);
  const appUrl = await db.createAppLogin();
  process.env.DATABASE_URL = appUrl;
  app = new Client({ connectionString: appUrl });
  await app.connect();
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, role, status, activated_at)
     VALUES ('admin@example.test', 'Aisha Rahman', 'scrypt$test', 'admin', 'active', now()) RETURNING id`,
  );
  admin = rows[0]!.id;
});

afterAll(async () => {
  await closePool();
  await app?.end();
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  await seed(owner, fixture, { discardEdits: true });
});

function file(bytes: Uint8Array | null, overrides: Partial<DocumentFileInput> = {}): DocumentFileInput {
  return { title: "Title search (sample)", kind: "title_search", sample: "on", filename: "search.pdf", bytes, ...overrides };
}

async function upload(parcelId = PARCEL, bytes: Uint8Array = tinyPdf(), overrides: Partial<DocumentFileInput> = {}): Promise<string> {
  const result = await uploadDocument(parcelId, file(bytes, overrides), admin);
  if (!result.ok) throw new Error(`upload failed: ${JSON.stringify(result)}`);
  return result.documentId;
}

async function counts() {
  const { rows } = await owner.query<{ documents: number; versions: number; entries: number }>(
    `SELECT (SELECT count(*)::int FROM documents) AS documents,
            (SELECT count(*)::int FROM document_versions) AS versions,
            (SELECT count(*)::int FROM change_log WHERE entity = 'document') AS entries`,
  );
  return rows[0]!;
}

async function entries(documentId: string) {
  const { rows } = await owner.query(
    "SELECT event, before, after, summary, changed_by FROM change_log WHERE entity = 'document' AND entity_id = $1 ORDER BY id",
    [documentId],
  );
  return rows;
}

describe("uploadDocument", () => {
  it("stores the bytes exactly, with their size, type, SHA-256 and the sample mark, and logs one upload", async () => {
    const bytes = tinyPng();
    const result = await uploadDocument(PARCEL, file(bytes, { title: "Site photo", kind: "photo", filename: "C:\\tmp\\site.PNG" }), admin);
    expect(result).toMatchObject({ ok: true, version: 1 });
    if (!result.ok) return;
    const { rows } = await owner.query(
      `SELECT d.parcel_id, d.title, d.kind, d.created_by, v.version, v.filename, v.media_type, v.size_bytes, v.sha256, v.content, v.sample, v.uploaded_by
         FROM documents d JOIN document_versions v ON v.document_id = d.id WHERE d.id = $1`,
      [result.documentId],
    );
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row).toMatchObject({
      parcel_id: PARCEL,
      title: "Site photo",
      kind: "photo",
      created_by: admin,
      version: 1,
      filename: "site.png",
      media_type: "image/png",
      size_bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      sample: true,
      uploaded_by: admin,
    });
    expect(Buffer.compare(row.content, Buffer.from(bytes))).toBe(0);
    const log = await entries(result.documentId);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ event: "upload", before: null, changed_by: admin });
    expect(log[0].after).toMatchObject({ id: result.documentId, parcelId: PARCEL, version: 1, archived: false, mediaType: "image/png" });
    expect(log[0].after).not.toHaveProperty("content");
    expect(log[0].summary).toBe(`Uploaded “Site photo” (Photo, version 1, PNG image, ${bytes.byteLength} bytes)`);
  });

  it("works on an estimated lot", async () => {
    expect(fixture.some((p) => p.id === ESTIMATED && p.estimateOf !== undefined)).toBe(true);
    await upload(ESTIMATED, tinyJpeg(), { kind: "photo" });
    expect((await getParcelDocuments(ESTIMATED)).active).toHaveLength(1);
  });

  it("refuses an invalid upload, and writes nothing", async () => {
    const result = await uploadDocument(PARCEL, file(htmlPage(), { filename: "plan.png", sample: undefined }), admin);
    expect(result).toEqual({ ok: false, reason: "invalid", errors: { file: DOCUMENT_MESSAGES.fileType, sample: DOCUMENT_MESSAGES.sample } });
    const tooBig = await uploadDocument(PARCEL, file(pngOfSize(MAX_DOCUMENT_BYTES + 1)), admin);
    expect(tooBig).toEqual({ ok: false, reason: "invalid", errors: { file: DOCUMENT_MESSAGES.fileTooLarge } });
    expect(await counts()).toEqual({ documents: 0, versions: 0, entries: 0 });
  });

  it("stores a file of exactly 4 MB", async () => {
    const id = await upload(PARCEL, pngOfSize(MAX_DOCUMENT_BYTES));
    expect((await getDocumentDownload(id, 1))?.sizeBytes).toBe(MAX_DOCUMENT_BYTES);
  });

  it("treats a missing or archived parcel as not found", async () => {
    expect(await uploadDocument("DL-XXX-999", file(tinyPdf()), admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await uploadDocument({}, file(tinyPdf()), admin)).toEqual({ ok: false, reason: "not_found" });
    const { rows } = await owner.query<{ version: number }>("SELECT version FROM parcels WHERE id = $1", [PARCEL]);
    expect((await archiveParcel(PARCEL, rows[0]!.version, admin)).ok).toBe(true);
    expect(await uploadDocument(PARCEL, file(tinyPdf()), admin)).toEqual({ ok: false, reason: "not_found" });
    expect((await counts()).documents).toBe(0);
  });

  it("refuses a 21st document, archived ones counting", async () => {
    for (let i = 0; i < 20; i += 1) await upload(PARCEL, tinyPdf(String(i)), { title: `Sample ${i}` });
    const first = (await getParcelDocuments(PARCEL)).active[0]!;
    expect((await archiveDocument(first.id, admin)).ok).toBe(true);
    const before = await counts();
    expect(await uploadDocument(PARCEL, file(tinyPdf()), admin)).toEqual({ ok: false, reason: "refused", message: TOO_MANY_DOCUMENTS_MESSAGE });
    expect(await counts()).toEqual(before);
    // Another parcel has its own limit.
    await upload("DL-SEL-017");
  });

  it("lets two uploads at once take only the last place", async () => {
    for (let i = 0; i < 19; i += 1) await upload(PARCEL, tinyPdf(String(i)), { title: `Sample ${i}` });
    const results = await Promise.all([uploadDocument(PARCEL, file(tinyPdf("a")), admin), uploadDocument(PARCEL, file(tinyPdf("b")), admin)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: "refused", message: TOO_MANY_DOCUMENTS_MESSAGE }]);
    expect((await getParcelDocuments(PARCEL)).total).toBe(20);
  });
});

describe("uploadDocumentVersion", () => {
  it("adds the next version and keeps the earlier one unchanged", async () => {
    const id = await upload();
    const v1 = await getDocumentDownload(id, 1);
    const result = await uploadDocumentVersion(id, file(tinyPng(), { title: "ignored", kind: "other", filename: "v2.png" }), 1, admin);
    expect(result).toMatchObject({ ok: true, documentId: id, version: 2 });
    expect(await getDocumentDownload(id, 1)).toEqual(v1);
    const v2 = await getDocumentDownload(id, 2);
    expect(v2).toMatchObject({ filename: "v2.png", mediaType: "image/png", sizeBytes: tinyPng().byteLength });
    const docs = await getParcelDocuments(PARCEL);
    expect(docs.active[0]).toMatchObject({ id, title: "Title search (sample)", kind: "title_search" });
    expect(docs.active[0]!.versions.map((v) => v.version)).toEqual([2, 1]);
    const log = await entries(id);
    expect(log.map((e) => e.event)).toEqual(["upload", "upload"]);
    expect(log[1].before).toMatchObject({ version: 1, mediaType: "application/pdf" });
    expect(log[1].after).toMatchObject({ version: 2, mediaType: "image/png" });
    expect(log[1].summary).toMatch(/^Uploaded version 2 of “Title search \(sample\)” \(PNG image, \d+ bytes\)$/);
  });

  it("is a conflict when the page's version is no longer the latest, and writes nothing", async () => {
    const id = await upload();
    expect((await uploadDocumentVersion(id, file(tinyPdf("2")), 1, admin)).ok).toBe(true);
    const before = await counts();
    for (const stale of [1, "1", 3, "x", undefined]) {
      expect(await uploadDocumentVersion(id, file(tinyPdf("3")), stale, admin)).toEqual({
        ok: false,
        reason: "conflict",
        message: DOCUMENT_CONFLICT_MESSAGE,
      });
    }
    expect(await counts()).toEqual(before);
  });

  it("refuses an 11th version", async () => {
    const id = await upload();
    for (let v = 1; v < 10; v += 1) expect((await uploadDocumentVersion(id, file(tinyPdf(String(v))), v, admin)).ok).toBe(true);
    const before = await counts();
    expect(await uploadDocumentVersion(id, file(tinyPdf("11")), 10, admin)).toEqual({ ok: false, reason: "refused", message: TOO_MANY_VERSIONS_MESSAGE });
    expect(await counts()).toEqual(before);
  });

  it("refuses an archived document, and an invalid file", async () => {
    const id = await upload();
    expect(await uploadDocumentVersion(id, file(htmlPage()), 1, admin)).toEqual({
      ok: false,
      reason: "invalid",
      errors: { file: DOCUMENT_MESSAGES.fileType },
    });
    await archiveDocument(id, admin);
    expect(await uploadDocumentVersion(id, file(tinyPdf("2")), 1, admin)).toEqual({ ok: false, reason: "refused", message: DOCUMENT_ARCHIVED_MESSAGE });
    expect((await counts()).versions).toBe(1);
  });

  it("treats an unknown document and an archived parcel's document as not found", async () => {
    expect(await uploadDocumentVersion("0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11", file(tinyPdf()), 1, admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await uploadDocumentVersion("not-a-uuid", file(tinyPdf()), 1, admin)).toEqual({ ok: false, reason: "not_found" });
    const id = await upload();
    const { rows } = await owner.query<{ version: number }>("SELECT version FROM parcels WHERE id = $1", [PARCEL]);
    await archiveParcel(PARCEL, rows[0]!.version, admin);
    expect(await uploadDocumentVersion(id, file(tinyPdf("2")), 1, admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await archiveDocument(id, admin)).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("archive and restore", () => {
  it("set and clear the mark, each with its entry, and refuse a repeat", async () => {
    const id = await upload();
    const archived = await archiveDocument(id, admin);
    expect(archived).toMatchObject({ ok: true, documentId: id, version: 1 });
    let docs = await getParcelDocuments(PARCEL);
    expect(docs.active).toEqual([]);
    expect(docs.archived).toHaveLength(1);
    expect(docs.archived[0]).toMatchObject({ id, archivedBy: "Aisha Rahman" });
    expect(docs.total).toBe(1);
    expect(await archiveDocument(id, admin)).toEqual({ ok: false, reason: "refused", message: DOCUMENT_ALREADY_ARCHIVED_MESSAGE });

    // An archived document can still be downloaded.
    expect(await getDocumentDownload(id, 1)).not.toBeNull();

    expect(await restoreDocument(id, admin)).toMatchObject({ ok: true });
    expect(await restoreDocument(id, admin)).toEqual({ ok: false, reason: "refused", message: DOCUMENT_NOT_ARCHIVED_MESSAGE });
    docs = await getParcelDocuments(PARCEL);
    expect(docs.active.map((d) => d.id)).toEqual([id]);
    expect(docs.active[0]).toMatchObject({ archivedAt: null, archivedBy: null });

    const log = await entries(id);
    expect(log.map((e) => [e.event, e.summary])).toEqual([
      ["upload", expect.any(String)],
      ["archive", "Archived “Title search (sample)”"],
      ["restore", "Restored “Title search (sample)”"],
    ]);
    expect(log[1].before).toMatchObject({ archived: false });
    expect(log[1].after).toMatchObject({ archived: true });
  });
});

describe("reading", () => {
  it("lists documents in the order they were added, with names, never content", async () => {
    const a = await upload(PARCEL, tinyPdf("a"), { title: "First" });
    const b = await upload(PARCEL, tinyPng(), { title: "Second", kind: "photo" });
    const docs = await getParcelDocuments(PARCEL);
    expect(docs.active.map((d) => [d.id, d.title])).toEqual([
      [a, "First"],
      [b, "Second"],
    ]);
    expect(docs.active[0]!.versions[0]).toMatchObject({ version: 1, uploadedBy: "Aisha Rahman" });
    expect(JSON.stringify(docs)).not.toContain("content");
    expect(await getParcelDocuments("DL-SEL-017")).toEqual({ active: [], archived: [], total: 0 });
  });

  it("shows no name once the uploader's account is deleted", async () => {
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash, role, status) VALUES ('gone@example.test', 'Gone', 'scrypt$x', 'admin', 'active') RETURNING id`,
    );
    const gone = rows[0]!.id;
    const result = await uploadDocument(PARCEL, file(tinyPdf()), gone);
    expect(result.ok).toBe(true);
    await owner.query("DELETE FROM users WHERE id = $1", [gone]);
    const docs = await getParcelDocuments(PARCEL);
    expect(docs.active[0]!.versions[0]!.uploadedBy).toBeNull();
  });

  it("gives no download for an unknown version, a bad ID or an archived parcel's document", async () => {
    const id = await upload();
    expect(await getDocumentDownload(id, 2)).toBeNull();
    expect(await getDocumentDownload(id, "0")).toBeNull();
    expect(await getDocumentDownload("x", 1)).toBeNull();
    expect(await getDocumentDownload(id, "1")).toMatchObject({ mediaType: "application/pdf" });
    const { rows } = await owner.query<{ version: number }>("SELECT version FROM parcels WHERE id = $1", [PARCEL]);
    await archiveParcel(PARCEL, rows[0]!.version, admin);
    expect(await getDocumentDownload(id, 1)).toBeNull();
    expect(await getParcelDocuments(PARCEL)).toEqual({ active: [], archived: [], total: 0 });
  });
});

describe("what the database itself refuses to the app role", () => {
  let documentId: string;

  beforeEach(async () => {
    documentId = await upload();
  });

  const refused = async (sql: string, values: unknown[] = []) => {
    await expect(app.query(sql, values)).rejects.toThrow();
  };

  it("never changes or deletes a version, or deletes a document", async () => {
    await refused("UPDATE document_versions SET filename = 'x.pdf' WHERE document_id = $1", [documentId]);
    await refused("UPDATE document_versions SET content = '\\x00' WHERE document_id = $1", [documentId]);
    await refused("DELETE FROM document_versions WHERE document_id = $1", [documentId]);
    await refused("DELETE FROM documents WHERE id = $1", [documentId]);
    await refused("UPDATE documents SET title = 'x' WHERE id = $1", [documentId]);
    await refused("UPDATE documents SET parcel_id = 'DL-SEL-017' WHERE id = $1", [documentId]);
    await refused("TRUNCATE documents CASCADE");
  });

  it("refuses a title with a control character, C1 included", async () => {
    for (const title of ["a\u0085b", "a\u009fb", "a\nb", "a\u007fb"]) {
      await expect(app.query("INSERT INTO documents (parcel_id, title, kind) VALUES ($1, $2, 'plan')", [PARCEL, title])).rejects.toThrow(
        /documents_title_no_control/,
      );
    }
    await expect(app.query("INSERT INTO documents (parcel_id, title, kind) VALUES ($1, 'Pelan tapak é', 'plan')", [PARCEL])).resolves.toBeDefined();
  });

  it("never chooses a document's ID or adds one archived", async () => {
    await refused("INSERT INTO documents (id, parcel_id, title, kind) VALUES (gen_random_uuid(), $1, 't', 'plan')", [PARCEL]);
    await refused("INSERT INTO documents (parcel_id, title, kind, archived_at) VALUES ($1, 't', 'plan', now())", [PARCEL]);
  });

  async function insertVersion(overrides: Record<string, unknown>) {
    const bytes = Buffer.from(tinyPdf());
    const v = {
      version: 2,
      filename: "v.pdf",
      media_type: "application/pdf",
      size_bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      content: bytes,
      sample: true,
      ...overrides,
    };
    return app.query(
      `INSERT INTO document_versions (document_id, version, filename, media_type, size_bytes, sha256, content, sample)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [documentId, v.version, v.filename, v.media_type, v.size_bytes, v.sha256, v.content, v.sample],
    );
  }

  it("holds every version's rules", async () => {
    await expect(insertVersion({ sample: false })).rejects.toThrow(/document_versions_sample_only/);
    await expect(insertVersion({ size_bytes: 3 })).rejects.toThrow(/document_versions_size_matches/);
    const big = Buffer.alloc(MAX_DOCUMENT_BYTES + 1);
    await expect(insertVersion({ content: big, size_bytes: big.byteLength })).rejects.toThrow(/document_versions_size_range/);
    await expect(insertVersion({ media_type: "text/html" })).rejects.toThrow(/document_versions_media_type_known/);
    await expect(insertVersion({ sha256: "abc" })).rejects.toThrow(/document_versions_sha256_format/);
    await expect(insertVersion({ filename: "../x.pdf" })).rejects.toThrow(/document_versions_filename_safe/);
    await expect(insertVersion({ filename: "a\\b.pdf" })).rejects.toThrow(/document_versions_filename_safe/);
    await expect(insertVersion({ filename: "a\u0085b.pdf" })).rejects.toThrow(/document_versions_filename_safe/);
    await expect(insertVersion({ filename: "a\tb.pdf" })).rejects.toThrow(/document_versions_filename_safe/);
    await expect(insertVersion({ version: 11 })).rejects.toThrow(/document_versions_version_range/);
    await expect(insertVersion({ version: 1 })).rejects.toThrow(/document_versions_pkey/);
    await expect(insertVersion({})).resolves.toBeDefined();
  });

  it("holds the change log's shape for documents", async () => {
    const after = JSON.stringify({ id: documentId });
    await refused(
      "INSERT INTO change_log (entity, entity_id, event, before, after, summary) VALUES ('document', $1, 'update', $2, $2, 's')",
      [documentId, after],
    );
    await refused("INSERT INTO change_log (entity, entity_id, event, before, after, summary) VALUES ('document', $1, 'archive', NULL, $2, 's')", [
      documentId,
      after,
    ]);
    await refused("INSERT INTO change_log (entity, entity_id, event, after, summary) VALUES ('document', $1, 'upload', $2, 's')", [
      documentId,
      JSON.stringify({ id: "other" }),
    ]);
    await refused("UPDATE change_log SET summary = 'x' WHERE entity = 'document'");
    await refused("DELETE FROM change_log WHERE entity = 'document'");
  });
});

describe("Recent changes", () => {
  it("lists document entries under the Documents kind, with their parcel and its status", async () => {
    const id = await upload(PARCEL, tinyPdf(), { title: "Plan (sample)" });
    await archiveDocument(id, admin);
    const page = await getRecentChanges({ ...NO_FILTERS, kind: "document" });
    expect(page.total).toBe(2);
    expect(page.entries.map((e) => [e.kind, e.event, e.entityId, e.document, e.parcelStatus, e.changedBy])).toEqual([
      ["document", "archive", id, { parcelId: PARCEL, title: "Plan (sample)" }, "active", "Aisha Rahman"],
      ["document", "upload", id, { parcelId: PARCEL, title: "Plan (sample)" }, "active", "Aisha Rahman"],
    ]);
    expect((await getRecentChanges({ ...NO_FILTERS, kind: "parcel" })).entries.some((e) => e.kind === "document")).toBe(false);
    const { rows } = await owner.query<{ version: number }>("SELECT version FROM parcels WHERE id = $1", [PARCEL]);
    await archiveParcel(PARCEL, rows[0]!.version, admin);
    const after = await getRecentChanges({ ...NO_FILTERS, kind: "document" });
    expect(after.entries.every((e) => e.parcelStatus === "archived")).toBe(true);
  });
});

describe("seeding", () => {
  it("refuses while documents are logged, and clears them with --discard-edits", async () => {
    await upload();
    await expect(seed(owner, fixture)).rejects.toThrow(SeedEditsError);
    expect((await counts()).documents).toBe(1);
    await seed(owner, fixture, { discardEdits: true });
    expect(await counts()).toEqual({ documents: 0, versions: 0, entries: 0 });
  });
});
