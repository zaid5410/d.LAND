import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import { archiveDocument, uploadDocument, uploadDocumentVersion } from "../../lib/db/documents";
import { getCitableDocuments, getLandReports, submitLandReport } from "../../lib/db/land-reports";
import { archiveParcel, EDIT_CONFLICT_MESSAGE, undoLatestChange } from "../../lib/db/parcel-edits";
import { getParcel } from "../../lib/db/parcels";
import { getRecentChanges } from "../../lib/db/recent-changes";
import { citationKey, emptyReportForm, NOTHING_REPORTED, type LandReportInput } from "../../lib/land-report";
import { EVIDENCE_MAX, GATE1_CRITERIA } from "../../lib/parcel-edit";
import { NO_FILTERS } from "../../lib/recent-changes";
import type { Parcel } from "../../lib/types";
import { readFixture, seed } from "../../scripts/lib/seed";
import { tinyPdf, tinyPng } from "../helpers/sample-files";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 43: land reports that update a parcel's Gate 1 checks, citing its
// documents as evidence (ARCHITECTURE.md §9.2, §10.9, §16, D29). Runs as a
// login in `dland_app`, so the grants in 0013_land_reports.sql are tested too.

let db: TestDatabase;
let owner: Client;
let app: Client;
let fixture: Parcel[];
let admin: string;

const PARCEL = "DL-SEL-001";
const OTHER_PARCEL = "DL-KDH-003";
const ESTIMATED = "DL-WPK-041";
const OWNERSHIP = GATE1_CRITERIA.indexOf("Ownership");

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

async function upload(parcelId = PARCEL, title = "Site visit photo"): Promise<string> {
  const result = await uploadDocument(parcelId, { title, kind: "photo", sample: "on", filename: "site.png", bytes: tinyPng() }, admin);
  if (!result.ok) throw new Error(`upload failed: ${JSON.stringify(result)}`);
  return result.documentId;
}

async function versionOf(parcelId = PARCEL): Promise<number> {
  const { rows } = await owner.query<{ version: number }>("SELECT version FROM parcels WHERE id = $1", [parcelId]);
  return rows[0]!.version;
}

async function stored(parcelId = PARCEL): Promise<Parcel> {
  const parcel = await getParcel(parcelId);
  if (!parcel) throw new Error("no parcel");
  return parcel;
}

function firstOption(parcelId = PARCEL): string {
  return fixture.find((p) => p.id === parcelId)!.options[0]!.id;
}

/** Ownership passes on the first option, citing `documentId` version 1. */
async function report(documentId: string, overrides: Partial<LandReportInput> = {}, parcelId = PARCEL): Promise<LandReportInput> {
  const form = emptyReportForm();
  form.findings[OWNERSHIP] = { status: "pass", reason: "Registered owner confirmed on site", citations: [citationKey(documentId, 1)] };
  return { ...form, inspectionDate: "2026-12-08", options: [firstOption(parcelId)], version: await versionOf(parcelId), ...overrides };
}

async function counts() {
  const { rows } = await owner.query<{ reports: number; entries: number; evidence: number }>(
    `SELECT (SELECT count(*)::int FROM land_reports) AS reports,
            (SELECT count(*)::int FROM change_log WHERE entity = 'parcel') AS entries,
            (SELECT count(*)::int FROM evidence) AS evidence`,
  );
  return rows[0]!;
}

describe("submitLandReport", () => {
  it("updates the check, adds linked evidence, adds 1 to the version, and writes one entry and one report naming it", async () => {
    const doc = await upload();
    const before = await stored();
    const version = await versionOf();
    const result = await submitLandReport(PARCEL, await report(doc), admin);
    expect(result).toMatchObject({ ok: true, version: version + 1 });
    if (!result.ok) return;

    const after = await stored();
    const added = after.evidence.at(-1)!;
    expect(after.evidence).toHaveLength(before.evidence.length + 1);
    expect(added).toMatchObject({
      description: "“Site visit photo”, version 1 (photo)",
      source: "Land report, inspection of 8 Dec 2026",
      asOf: "2026-12-08",
      documentId: doc,
      documentVersion: 1,
    });
    expect(after.options[0]!.checks[OWNERSHIP]).toEqual({
      criterion: "Ownership",
      status: "pass",
      reason: "Registered owner confirmed on site",
      evidenceIds: [added.id],
    });
    expect(after.options[0]!.ratings).toEqual(before.options[0]!.ratings);

    const entries = await owner.query("SELECT id::text AS id, event, summary, changed_by FROM change_log WHERE entity = 'parcel' AND entity_id = $1", [
      PARCEL,
    ]);
    expect(entries.rows).toEqual([
      {
        id: result.entryId,
        event: "report",
        summary: "Land report, inspection of 8 Dec 2026: Ownership: Pass; on 1 option; cites 1 document version",
        changed_by: admin,
      },
    ]);
    const reports = await owner.query("SELECT id::text AS id, parcel_id, change_log_id::text AS entry, report, submitted_by FROM land_reports");
    expect(reports.rows).toEqual([
      {
        id: result.reportId,
        parcel_id: PARCEL,
        entry: result.entryId,
        submitted_by: admin,
        report: {
          inspectionDate: "2026-12-08",
          optionIds: [firstOption()],
          findings: [
            {
              criterion: "Ownership",
              status: "pass",
              reason: "Registered owner confirmed on site",
              citations: [{ documentId: doc, version: 1, title: "Site visit photo", kind: "photo" }],
            },
          ],
        },
      },
    ]);
  });

  it("reuses the evidence item of a version an earlier report cited", async () => {
    const doc = await upload();
    expect((await submitLandReport(PARCEL, await report(doc), admin)).ok).toBe(true);
    const first = await stored();
    const second = await report(doc);
    second.findings[OWNERSHIP] = { status: "fail", reason: "A second owner claims the land", citations: [citationKey(doc, 1)] };
    expect((await submitLandReport(PARCEL, second, admin)).ok).toBe(true);
    const after = await stored();
    expect(after.evidence).toEqual(first.evidence);
    expect(after.options[0]!.checks[OWNERSHIP]!.evidenceIds).toEqual([first.evidence.at(-1)!.id]);
  });

  it("works on an estimated lot", async () => {
    const doc = await upload(ESTIMATED);
    const result = await submitLandReport(ESTIMATED, await report(doc, {}, ESTIMATED), admin);
    expect(result.ok).toBe(true);
  });

  it("is a conflict when the version is stale, and writes nothing", async () => {
    const doc = await upload();
    const input = await report(doc, { version: (await versionOf()) + 1 });
    const was = await counts();
    expect(await submitLandReport(PARCEL, input, admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await counts()).toEqual(was);
  });

  it("refuses an invalid report, one that changes nothing, and one citing another parcel's document, writing nothing", async () => {
    const doc = await upload();
    const elsewhere = await upload(OTHER_PARCEL, "Elsewhere");
    const was = await counts();

    const noOption = await submitLandReport(PARCEL, await report(doc, { options: [] }), admin);
    expect(noOption).toMatchObject({ ok: false, reason: "invalid", errors: { options: expect.any(String) } });

    const foreign = await report(doc);
    foreign.findings[OWNERSHIP]!.citations = [citationKey(elsewhere, 1)];
    expect(await submitLandReport(PARCEL, foreign, admin)).toMatchObject({
      ok: false,
      reason: "invalid",
      errors: { [`findings.${OWNERSHIP}.citations`]: expect.stringMatching(/not on this parcel/) },
    });

    expect(await counts()).toEqual(was);

    // The same report twice: the second changes nothing.
    expect((await submitLandReport(PARCEL, await report(doc), admin)).ok).toBe(true);
    const repeated = await counts();
    expect(await submitLandReport(PARCEL, await report(doc), admin)).toEqual({ ok: false, reason: "invalid", errors: { form: NOTHING_REPORTED } });
    expect(await counts()).toEqual(repeated);
  });

  it("refuses a report past the most evidence items", async () => {
    const doc = await upload();
    const parcel = await stored();
    await owner.query(
      `INSERT INTO evidence (parcel_id, id, sort_order, description, source, synthetic)
       SELECT $1, 'E' || (900 + n), 100 + n, 'Filler', 'Filler', true FROM generate_series(1, $2::int) AS n`,
      [PARCEL, EVIDENCE_MAX - parcel.evidence.length],
    );
    const was = await counts();
    expect(await submitLandReport(PARCEL, await report(doc), admin)).toMatchObject({
      ok: false,
      reason: "invalid",
      errors: { form: expect.stringMatching(/past 30/) },
    });
    expect(await counts()).toEqual(was);
  });

  it("refuses citing an archived document, and can cite any version of an active one", async () => {
    const doc = await upload();
    const v2 = await uploadDocumentVersion(doc, { sample: "on", filename: "site.pdf", bytes: tinyPdf() }, 1, admin);
    expect(v2.ok).toBe(true);
    expect((await getCitableDocuments(PARCEL)).map((d) => d.versions)).toEqual([[2, 1]]);
    expect((await submitLandReport(PARCEL, await report(doc), admin)).ok).toBe(true);

    expect((await archiveDocument(doc, admin)).ok).toBe(true);
    expect(await getCitableDocuments(PARCEL)).toEqual([]);
    const again = await report(doc);
    again.findings[OWNERSHIP] = { status: "fail", reason: "Changed", citations: [citationKey(doc, 2)] };
    expect(await submitLandReport(PARCEL, again, admin)).toMatchObject({ ok: false, reason: "invalid" });
    // The evidence that already cites it stays.
    expect((await stored()).evidence.at(-1)).toMatchObject({ documentId: doc, documentVersion: 1 });
  });

  it("treats an archived or missing parcel as not found", async () => {
    const doc = await upload();
    const input = await report(doc);
    expect((await archiveParcel(PARCEL, await versionOf(), admin)).ok).toBe(true);
    const was = await counts();
    expect(await submitLandReport(PARCEL, { ...input, version: await versionOf() }, admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await submitLandReport("DL-NOPE-999", input, admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await submitLandReport({ id: 1 }, input, admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await counts()).toEqual(was);
    expect(await getLandReports(PARCEL)).toEqual([]);
    expect(await getCitableDocuments(PARCEL)).toEqual([]);
  });
});

describe("undo of a report", () => {
  it("restores the checks and evidence exactly, keeps the report row, and reads as undone; undoing the undo puts it back", async () => {
    const doc = await upload();
    const before = await stored();
    const submitted = await submitLandReport(PARCEL, await report(doc), admin);
    if (!submitted.ok) throw new Error("report failed");
    const after = await stored();

    const undo = await undoLatestChange(PARCEL, submitted.entryId, admin);
    expect(undo.ok).toBe(true);
    expect(await stored()).toEqual(before);
    let reports = await getLandReports(PARCEL);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      id: submitted.reportId,
      entryId: submitted.entryId,
      submittedBy: "Aisha Rahman",
      status: { state: "undone", by: "Aisha Rahman" },
    });

    if (!undo.ok) return;
    expect((await undoLatestChange(PARCEL, undo.entryId, admin)).ok).toBe(true);
    expect(await stored()).toEqual(after);
    reports = await getLandReports(PARCEL);
    expect(reports[0]!.status).toEqual({ state: "in_effect" });
  });

  it("lists reports newest first, with the submitter's name", async () => {
    const doc = await upload();
    expect((await submitLandReport(PARCEL, await report(doc), admin)).ok).toBe(true);
    const second = await report(doc, { inspectionDate: "2026-12-09" });
    second.findings[OWNERSHIP] = { status: "unknown", reason: "Owner moved away", citations: [] };
    expect((await submitLandReport(PARCEL, second, admin)).ok).toBe(true);
    const reports = await getLandReports(PARCEL);
    expect(reports.map((r) => r.report.inspectionDate)).toEqual(["2026-12-09", "2026-12-08"]);
    expect(reports.every((r) => r.submittedBy === "Aisha Rahman" && r.status.state === "in_effect")).toBe(true);
  });
});

describe("the database refuses", () => {
  async function refused(sql: string, values: unknown[] = []) {
    await app.query("SAVEPOINT s");
    await expect(app.query(sql, values)).rejects.toThrow();
    await app.query("ROLLBACK TO SAVEPOINT s");
  }

  it("an app-role UPDATE or DELETE on land_reports, and an evidence row citing another parcel's document", async () => {
    const doc = await upload();
    expect((await submitLandReport(PARCEL, await report(doc), admin)).ok).toBe(true);
    const elsewhere = await upload(OTHER_PARCEL, "Elsewhere");
    await app.query("BEGIN");
    try {
      await refused("UPDATE land_reports SET report = '{}'::jsonb");
      await refused("DELETE FROM land_reports");
      await refused("INSERT INTO land_reports (id, parcel_id, change_log_id, report) VALUES (gen_random_uuid(), $1, 1, '{}')", [PARCEL]);
      await refused(
        `INSERT INTO evidence (parcel_id, id, sort_order, description, source, synthetic, document_id, document_version)
         VALUES ($1, 'E990', 990, 'd', 's', true, $2, 1)`,
        [PARCEL, elsewhere],
      );
      await refused(
        `INSERT INTO evidence (parcel_id, id, sort_order, description, source, synthetic, document_id, document_version)
         VALUES ($1, 'E991', 991, 'd', 's', true, $2, NULL)`,
        [PARCEL, doc],
      );
      await refused(
        `INSERT INTO evidence (parcel_id, id, sort_order, description, source, synthetic, document_id, document_version)
         VALUES ($1, 'E992', 992, 'd', 's', true, $2, 3)`,
        [PARCEL, doc],
      );
    } finally {
      await app.query("ROLLBACK");
    }
  });

  it("a report entry that is not a parcel entry", async () => {
    await expect(
      owner.query(`INSERT INTO change_log (entity, entity_id, event, before, after, summary) VALUES ('document', 'x', 'report', '{}', '{"id":"x"}', 's')`),
    ).rejects.toThrow();
  });
});

describe("the seed", () => {
  it("with --discard-edits clears land reports and their evidence, and the parcels read back as the fixture", async () => {
    const doc = await upload();
    expect((await submitLandReport(PARCEL, await report(doc), admin)).ok).toBe(true);
    await seed(owner, fixture, { discardEdits: true });
    const { rows } = await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM land_reports");
    expect(rows[0]!.n).toBe(0);
    expect(await stored()).toEqual(fixture.find((p) => p.id === PARCEL));
  });
});

describe("Recent changes", () => {
  it("lists a report under Land reports, and not under Parcels", async () => {
    const doc = await upload();
    const submitted = await submitLandReport(PARCEL, await report(doc), admin);
    if (!submitted.ok) throw new Error("report failed");
    const reports = await getRecentChanges({ ...NO_FILTERS, kind: "report" });
    expect(reports.entries.map((e) => [e.key, e.kind, e.event, e.entityId, e.parcelStatus])).toEqual([
      [`c${submitted.entryId}`, "report", "report", PARCEL, "active"],
    ]);
    const parcels = await getRecentChanges({ ...NO_FILTERS, kind: "parcel" });
    expect(parcels.entries.some((e) => e.key === `c${submitted.entryId}`)).toBe(false);
    const all = await getRecentChanges(NO_FILTERS);
    expect(all.entries.find((e) => e.key === `c${submitted.entryId}`)?.kind).toBe("report");
  });
});
