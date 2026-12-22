import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import { uploadDocument } from "../../lib/db/documents";
import { submitLandReport } from "../../lib/db/land-reports";
import {
  EDIT_CONFLICT_MESSAGE,
  ESTIMATED_LOT_MESSAGE,
  revertToOriginal,
  saveParcelFacts,
  saveParcelOptions,
  saveParcelScreening,
  undoLatestChange,
} from "../../lib/db/parcel-edits";
import { getParcel, getParcels } from "../../lib/db/parcels";
import { citationKey, emptyReportForm } from "../../lib/land-report";
import { factsToForm, NOTHING_TO_SAVE, optionsToForm } from "../../lib/parcel-edit";
import { screeningToForm, type ScreeningFindingForm, type ScreeningForm } from "../../lib/screening";
import type { Parcel, ScreeningFactor } from "../../lib/types";
import { loadMigrations, migrate } from "../../scripts/lib/migrations";
import { readFixture, seed } from "../../scripts/lib/seed";
import { tinyPng } from "../helpers/sample-files";
import { createEmptyDatabase, createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 45 (ARCHITECTURE.md §9.2, §10.11, §16, D31): the climate screening.
// Runs as a login in `dland_app`, so the grants in 0015 are tested too.

let db: TestDatabase;
let owner: Client;
let app: Client;
let fixture: Parcel[];
let admin: string;

const PLAIN = "DL-SEL-001";
const SCREENED = "DL-SBH-021";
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

const original = (id: string): Parcel => structuredClone(fixture.find((p) => p.id === id)!);
const form = (id: string, factor: ScreeningFactor, change: Partial<ScreeningFindingForm>): ScreeningForm => {
  const base = screeningToForm(original(id));
  return { ...base, [factor]: { ...base[factor], ...change } };
};
const HIGH_FLOOD = { level: "high", reason: "Floods most years (invented)", evidence: ["E3"] };

async function state(id: string) {
  const { rows } = await owner.query<{ version: number; entries: number; findings: number }>(
    `SELECT version,
            (SELECT count(*)::int FROM change_log WHERE entity_id = $1) AS entries,
            (SELECT count(*)::int FROM screening_findings WHERE parcel_id = $1) AS findings
       FROM parcels WHERE id = $1`,
    [id],
  );
  return rows[0]!;
}

async function latest(id: string) {
  const { rows } = await owner.query<{ id: string; event: string; summary: string }>(
    "SELECT id::text AS id, event, summary FROM change_log WHERE entity_id = $1 ORDER BY change_log.id DESC LIMIT 1",
    [id],
  );
  return rows[0]!;
}

describe("the migration and the seed", () => {
  it("the migration leaves a parcel that was already there not assessed", async () => {
    const all = await loadMigrations();
    const at = all.findIndex((m) => m.file === "0015_climate_screening.sql");
    expect(at).toBeGreaterThan(0);
    const old = await createEmptyDatabase();
    const client = await old.connect();
    try {
      await migrate(client, all.slice(0, at));
      await client.query("INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation) VALUES ('P1', 's', 'd', 'm', 1, 'idle')");
      await migrate(client, all.slice(0, at + 1));
      expect((await client.query("SELECT count(*)::int AS n FROM parcels")).rows).toEqual([{ n: 1 }]);
      expect((await client.query("SELECT count(*)::int AS n FROM screening_findings")).rows).toEqual([{ n: 0 }]);
    } finally {
      await client.end();
      await old.drop();
    }
  });

  it("round-trips every parcel, with the screening absent where none is recorded", async () => {
    const parcels = await getParcels();
    expect(parcels).toEqual([...fixture].sort((a, b) => (a.id < b.id ? -1 : 1)));
    for (const p of parcels) expect(Object.hasOwn(p, "screening"), p.id).toBe(original(p.id).screening !== undefined);
  });
});

describe("saveParcelScreening", () => {
  it("writes the rows, adds 1 to the version and appends one update entry", async () => {
    expect(await saveParcelScreening(PLAIN, form(PLAIN, "flood_exposure", HIGH_FLOOD), 0, admin)).toMatchObject({ ok: true, version: 1 });
    expect(await getParcel(PLAIN)).toEqual({
      ...original(PLAIN),
      screening: { flood_exposure: { level: "high", reason: HIGH_FLOOD.reason, evidenceIds: ["E3"] } },
    });
    expect(await state(PLAIN)).toEqual({ version: 1, entries: 1, findings: 1 });
    expect(await latest(PLAIN)).toMatchObject({ event: "update", summary: "Screening, Flood exposure: Not assessed → High concern" });
  });

  it("keeps a reason for a condition that is not assessed, and removes the rows when a condition is cleared", async () => {
    expect(await saveParcelScreening(PLAIN, form(PLAIN, "soil", { reason: "No soil test yet" }), 0, admin)).toMatchObject({ ok: true });
    expect((await getParcel(PLAIN))!.screening).toEqual({ soil: { level: null, reason: "No soil test yet", evidenceIds: [] } });
    expect(await saveParcelScreening(PLAIN, screeningToForm(original(PLAIN)), 1, admin)).toMatchObject({ ok: true, version: 2 });
    expect(await getParcel(PLAIN)).toEqual(original(PLAIN));
    expect((await state(PLAIN)).findings).toBe(0);
  });

  it.each([1, -1, "0", null, undefined])("treats version %j as a conflict and writes nothing", async (version) => {
    const result = await saveParcelScreening(PLAIN, form(PLAIN, "flood_exposure", HIGH_FLOOD), version, admin);
    expect(result).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await state(PLAIN)).toEqual({ version: 0, entries: 0, findings: 0 });
  });

  it("refuses an invalid form beside its field, an unchanged one and an unknown parcel, and writes nothing", async () => {
    expect(await saveParcelScreening(PLAIN, form(PLAIN, "flood_exposure", { ...HIGH_FLOOD, evidence: [] }), 0, admin)).toEqual({
      ok: false,
      reason: "invalid",
      errors: { "flood_exposure.evidence": "Cite at least one evidence item for this level." },
    });
    expect(await saveParcelScreening(PLAIN, screeningToForm(original(PLAIN)), 0, admin)).toMatchObject({
      reason: "invalid",
      errors: { form: NOTHING_TO_SAVE },
    });
    expect(await saveParcelScreening("DL-XXX-999", {}, 0, admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await state(PLAIN)).toEqual({ version: 0, entries: 0, findings: 0 });
  });

  it("saves an estimated lot's screening, while its facts still cannot change", async () => {
    expect(await saveParcelScreening(ESTIMATED, form(ESTIMATED, "heat", { reason: "Not looked at yet" }), 0, admin)).toMatchObject({ ok: true });
    expect((await getParcel(ESTIMATED))!.screening).toEqual({ heat: { level: null, reason: "Not looked at yet", evidenceIds: [] } });
    expect(await saveParcelFacts(ESTIMATED, { ...factsToForm(original(ESTIMATED)), areaHa: "9", version: 1 }, admin)).toMatchObject({
      reason: "refused",
      message: ESTIMATED_LOT_MESSAGE,
    });
  });
});

describe("other changes to the parcel", () => {
  it("a facts save, an options save and a land report leave the screening unchanged", async () => {
    const { screening } = original(SCREENED);
    expect(await saveParcelFacts(SCREENED, { ...factsToForm(original(SCREENED)), district: "Beluran", version: 0 }, admin)).toMatchObject({ ok: true });
    expect((await getParcel(SCREENED))!.screening).toEqual(screening);

    const options = optionsToForm(original(SCREENED));
    options.options[0]!.nextAction = "Confirm the plots in use";
    expect(await saveParcelOptions(SCREENED, { ...options, version: 1 }, admin)).toMatchObject({ ok: true });
    expect((await getParcel(SCREENED))!.screening).toEqual(screening);

    const doc = await uploadDocument(SCREENED, { title: "Site photo", kind: "photo", sample: "on", filename: "a.png", bytes: tinyPng() }, admin);
    if (!doc.ok) throw new Error(JSON.stringify(doc));
    const report = emptyReportForm();
    report.findings[0] = { status: "pass", reason: "Confirmed on site", citations: [citationKey(doc.documentId, 1)] };
    const { version } = await state(SCREENED);
    const submitted = await submitLandReport(
      SCREENED,
      { ...report, inspectionDate: "2026-12-08", options: [original(SCREENED).options[0]!.id], version },
      admin,
    );
    expect(submitted).toMatchObject({ ok: true });
    expect((await getParcel(SCREENED))!.screening).toEqual(screening);
  });

  it("refuses removing evidence the screening cites", async () => {
    const options = optionsToForm(original(SCREENED));
    const result = await saveParcelOptions(SCREENED, { ...options, evidence: options.evidence.filter((e) => e.id !== "E7"), version: 0 }, admin);
    expect(result).toMatchObject({ ok: false, reason: "invalid", errors: { evidence: expect.stringMatching(/Evidence E7 cannot be removed/) } });
    expect(await getParcel(SCREENED)).toEqual(original(SCREENED));
  });

  it("undo restores the earlier screening exactly", async () => {
    expect(await saveParcelScreening(SCREENED, form(SCREENED, "soil", { level: "low", reason: "Stable now", evidence: ["E5", "E3"] }), 0, admin)).toMatchObject({ ok: true });
    expect(await undoLatestChange(SCREENED, (await latest(SCREENED)).id, admin)).toMatchObject({ ok: true, version: 2 });
    expect(await getParcel(SCREENED)).toEqual(original(SCREENED));
    expect((await latest(SCREENED)).summary).toMatch(/^Undid change \d+: Screening, Soil: Low concern → High concern$/);
  });

  it("undoes an entry from before this ticket, whose snapshots have no screening", async () => {
    // As ticket 37 left it: the entry's `before` and `after` are parcels without a `screening` key.
    const before = original(PLAIN);
    const after = { ...before, district: "Klang" };
    await owner.query("UPDATE parcels SET district = 'Klang', version = 1 WHERE id = $1", [PLAIN]);
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO change_log (entity, entity_id, event, before, after, summary)
       VALUES ('parcel', $1, 'update', $2, $3, 'District: Petaling → Klang') RETURNING id::text AS id`,
      [PLAIN, JSON.stringify(before), JSON.stringify(after)],
    );
    expect(await undoLatestChange(PLAIN, rows[0]!.id, admin)).toMatchObject({ ok: true });
    expect(await getParcel(PLAIN)).toEqual(before);
  });

  it("revert clears a screening the original does not have, and restores one it does", async () => {
    expect(await saveParcelScreening(PLAIN, form(PLAIN, "flood_exposure", HIGH_FLOOD), 0, admin)).toMatchObject({ ok: true });
    expect(await revertToOriginal(PLAIN, 1, admin)).toMatchObject({ ok: true });
    expect(await getParcel(PLAIN)).toEqual(original(PLAIN));

    const blank = Object.fromEntries(Object.keys(screeningToForm(original(PLAIN))).map((f) => [f, { level: "", reason: "", evidence: [] }]));
    expect(await saveParcelScreening(SCREENED, blank, 0, admin)).toMatchObject({ ok: true });
    expect((await getParcel(SCREENED))!.screening).toBeUndefined();
    expect(await revertToOriginal(SCREENED, 1, admin)).toMatchObject({ ok: true });
    expect(await getParcel(SCREENED)).toEqual(original(SCREENED));
  });
});

describe("the database", () => {
  const finding = "INSERT INTO screening_findings (parcel_id, factor, level, reason) VALUES ($1, $2, $3, $4)";

  it.each([
    ["an unknown condition", ["noise", "low", "x"], "screening_findings_factor_known"],
    ["an unknown level", ["heat", "severe", "x"], "screening_findings_level_known"],
    ["a blank reason", ["heat", "low", "  "], "screening_findings_reason_not_blank"],
  ])("refuses %s", async (_name, values, constraint) => {
    await expect(owner.query(finding, [PLAIN, ...values])).rejects.toMatchObject({ constraint });
  });

  it("refuses a citation of another parcel's evidence, and a repeated one", async () => {
    await owner.query("INSERT INTO evidence (parcel_id, id, sort_order, description, source) VALUES ($1, 'E90', 90, 'd', 's')", [ESTIMATED]);
    await owner.query(finding, [PLAIN, "heat", "low", "x"]);
    const cite = "INSERT INTO screening_evidence (parcel_id, factor, position, evidence_id) VALUES ($1, 'heat', $2, $3)";
    await expect(owner.query(cite, [PLAIN, 0, "E90"])).rejects.toMatchObject({ constraint: "screening_evidence_same_parcel" });
    await owner.query(cite, [PLAIN, 0, "E1"]);
    await expect(owner.query(cite, [PLAIN, 1, "E1"])).rejects.toMatchObject({ constraint: "screening_evidence_cited_once" });
  });

  it("deletes the screening with its parcel", async () => {
    await owner.query("DELETE FROM parcels WHERE id = $1", [SCREENED]);
    const { rows } = await owner.query(
      `SELECT (SELECT count(*)::int FROM screening_findings WHERE parcel_id = $1) AS findings,
              (SELECT count(*)::int FROM screening_evidence WHERE parcel_id = $1) AS evidence`,
      [SCREENED],
    );
    expect(rows).toEqual([{ findings: 0, evidence: 0 }]);
  });
});
