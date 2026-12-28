import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import { uploadDocument } from "../../lib/db/documents";
import { submitLandReport } from "../../lib/db/land-reports";
import {
  EDIT_CONFLICT_MESSAGE,
  revertToOriginal,
  saveParcelFacts,
  saveParcelOptions,
  saveParcelScreening,
  undoLatestChange,
} from "../../lib/db/parcel-edits";
import { getParcel, getParcels } from "../../lib/db/parcels";
import { citationKey, emptyReportForm } from "../../lib/land-report";
import { factsToForm, optionsToForm, type EmissionForm, type OptionsForm } from "../../lib/parcel-edit";
import { screeningToForm } from "../../lib/screening";
import type { EmissionSource, Parcel } from "../../lib/types";
import { loadMigrations, migrate } from "../../scripts/lib/migrations";
import { readFixture, seed } from "../../scripts/lib/seed";
import { tinyPng } from "../helpers/sample-files";
import { createEmptyDatabase, createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 46 (ARCHITECTURE.md §9.2, §10.11, §16, D32): each option's likely
// emissions and climate resilience benefits. Saves run as a login in
// `dland_app`, so the grants in 0016 are tested too.

let db: TestDatabase;
let owner: Client;
let fixture: Parcel[];
let admin: string;

const PLAIN = "DL-SEL-001";
const PLAIN_OPTION = "DL-SEL-001-retain";
const FULL = "DL-SWK-034";
const ESTIMATED = "DL-WPK-041";

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  fixture = (await readFixture()) as Parcel[];
  await seed(owner, fixture);
  process.env.DATABASE_URL = await db.createAppLogin();
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, role, status, activated_at)
     VALUES ('admin@example.test', 'Aisha Rahman', 'scrypt$test', 'admin', 'active', now()) RETURNING id`,
  );
  admin = rows[0]!.id;
});

afterAll(async () => {
  await closePool();
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  await seed(owner, fixture, { discardEdits: true });
});

const original = (id: string): Parcel => structuredClone(fixture.find((p) => p.id === id)!);
const evidenceId = (id: string) => original(id).evidence[0]!.id;

/** The parcel's own form, with one source of its first option and that option's benefits changed. */
function form(parcel: Parcel, source: EmissionSource, change: Partial<EmissionForm>, benefits?: string): OptionsForm {
  const f = optionsToForm(parcel);
  Object.assign(f.options[0]!.emissions[source], change);
  if (benefits !== undefined) f.options[0]!.resilienceBenefits = benefits;
  return f;
}
const save = (id: string, f: OptionsForm, version: number) => saveParcelOptions(id, { ...f, version }, admin);
const current = async (id: string): Promise<Parcel> => structuredClone((await getParcel(id))!);

async function state(id: string) {
  const { rows } = await owner.query<{ version: number; entries: number; estimates: number }>(
    `SELECT version,
            (SELECT count(*)::int FROM change_log WHERE entity_id = $1) AS entries,
            (SELECT count(*)::int FROM option_emissions WHERE parcel_id = $1) AS estimates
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
  it("the migration leaves an option that was already there not assessed, with no benefits", async () => {
    const all = await loadMigrations();
    const at = all.findIndex((m) => m.file === "0016_option_emissions.sql");
    expect(at).toBeGreaterThan(0);
    const old = await createEmptyDatabase();
    const client = await old.connect();
    try {
      await migrate(client, all.slice(0, at));
      await client.query("INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation) VALUES ('P1', 's', 'd', 'm', 1, 'idle')");
      await client.query(
        `INSERT INTO options (parcel_id, id, sort_order, pathway, funding_status, risks, non_monetised_impacts, consulted_agencies, required_approvals, next_action)
         VALUES ('P1', 'O1', 0, 'retain', 'unconfirmed', '{}', '{}', '{}', '{}', 'x')`,
      );
      await migrate(client, all.slice(0, at + 1));
      expect((await client.query("SELECT id, resilience_benefits FROM options")).rows).toEqual([{ id: "O1", resilience_benefits: [] }]);
      expect((await client.query("SELECT count(*)::int AS n FROM option_emissions")).rows).toEqual([{ n: 0 }]);
    } finally {
      await client.end();
      await old.drop();
    }
  });

  it("round-trips every parcel, with both fields absent where nothing is recorded", async () => {
    expect(await getParcels()).toEqual([...fixture].sort((a, b) => (a.id < b.id ? -1 : 1)));
  });
});

describe("saveParcelOptions", () => {
  it("writes, changes and clears estimates and benefits, with one history entry each", async () => {
    const cite = [evidenceId(PLAIN)];
    const first = form(original(PLAIN), "operations", { tonnes: "4.5", reason: "Mowing fuel", evidence: cite }, "Shade\nFlood storage");
    expect(await save(PLAIN, first, 0)).toMatchObject({ ok: true, version: 1 });
    const saved = await current(PLAIN);
    expect(saved.options[0]).toEqual({
      ...original(PLAIN).options[0],
      emissions: { operations: { tonnesCo2e: 4.5, reason: "Mowing fuel", evidenceIds: cite } },
      resilienceBenefits: ["Shade", "Flood storage"],
    });
    expect(await state(PLAIN)).toEqual({ version: 1, entries: 1, estimates: 1 });
    expect(await latest(PLAIN)).toMatchObject({
      event: "update",
      summary: `Option ${PLAIN_OPTION}: Operations emissions: Not assessed → 4.5 tCO₂e a year; Option ${PLAIN_OPTION}: Climate resilience benefits changed`,
    });

    expect(await save(PLAIN, form(saved, "operations", { tonnes: "0" }), 1)).toMatchObject({ ok: true, version: 2 });
    expect((await current(PLAIN)).options[0]!.emissions!.operations!.tonnesCo2e).toBe(0);

    expect(await save(PLAIN, optionsToForm(original(PLAIN)), 2)).toMatchObject({ ok: true, version: 3 });
    expect(await getParcel(PLAIN)).toEqual(original(PLAIN));
    expect(await state(PLAIN)).toEqual({ version: 3, entries: 3, estimates: 0 });
  });

  it("refuses an estimate without evidence and a stale version, and writes nothing", async () => {
    const f = form(original(PLAIN), "operations", { tonnes: "4.5", reason: "Mowing fuel" });
    expect(await save(PLAIN, f, 0)).toEqual({
      ok: false,
      reason: "invalid",
      errors: { "options.0.emissions.operations.evidence": "Cite at least one evidence item for this estimate." },
    });
    expect(await save(PLAIN, f, 5)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await state(PLAIN)).toEqual({ version: 0, entries: 0, estimates: 0 });
  });

  it("cites evidence added in the same save, and saves an estimated lot's estimate", async () => {
    const f = form(original(ESTIMATED), "construction", { tonnes: "0", reason: "Nothing built", evidence: ["new-1"] });
    f.evidence.push({ key: "new-1", id: null, description: "Invented desk note", source: "Invented", asOf: "" });
    expect(await save(ESTIMATED, f, 0)).toMatchObject({ ok: true });
    const parcel = await current(ESTIMATED);
    expect(parcel.options[0]!.emissions!.construction!.evidenceIds).toEqual([parcel.evidence.at(-1)!.id]);
  });
});

describe("other changes to the parcel", () => {
  it("a facts save, a screening save and a land report leave them unchanged", async () => {
    const carbon = (p: Parcel) => p.options.map((o) => [o.id, o.emissions, o.resilienceBenefits]);
    const before = carbon(original(FULL));
    expect(await saveParcelFacts(FULL, { ...factsToForm(original(FULL)), district: "Kanowit", version: 0 }, admin)).toMatchObject({ ok: true });
    expect(carbon(await current(FULL))).toEqual(before);

    const screening = screeningToForm(original(FULL));
    screening.heat = { level: "low", reason: "Breezy site", evidence: ["E3"] };
    expect(await saveParcelScreening(FULL, screening, 1, admin)).toMatchObject({ ok: true });
    expect(carbon(await current(FULL))).toEqual(before);

    const doc = await uploadDocument(FULL, { title: "Site photo", kind: "photo", sample: "on", filename: "a.png", bytes: tinyPng() }, admin);
    if (!doc.ok) throw new Error(JSON.stringify(doc));
    const report = emptyReportForm();
    report.findings[0] = { status: "pass", reason: "Confirmed on site", citations: [citationKey(doc.documentId, 1)] };
    const { version } = await state(FULL);
    const options = [original(FULL).options[0]!.id];
    expect(await submitLandReport(FULL, { ...report, inspectionDate: "2026-12-08", options, version }, admin)).toMatchObject({ ok: true });
    expect(carbon(await current(FULL))).toEqual(before);
  });

  it("undo and revert restore them exactly", async () => {
    const cleared = optionsToForm(original(FULL));
    for (const o of cleared.options) {
      for (const e of Object.values(o.emissions)) Object.assign(e, { tonnes: "", reason: "", evidence: [] });
      o.resilienceBenefits = "";
    }
    expect(await save(FULL, cleared, 0)).toMatchObject({ ok: true });
    expect((await state(FULL)).estimates).toBe(0);
    expect(await undoLatestChange(FULL, (await latest(FULL)).id, admin)).toMatchObject({ ok: true, version: 2 });
    expect(await getParcel(FULL)).toEqual(original(FULL));

    expect(await save(FULL, cleared, 2)).toMatchObject({ ok: true });
    expect(await revertToOriginal(FULL, 3, admin)).toMatchObject({ ok: true });
    expect(await getParcel(FULL)).toEqual(original(FULL));

    // A revert to an original without any clears them.
    const f = form(original(PLAIN), "operations", { tonnes: "1", reason: "x", evidence: [evidenceId(PLAIN)] }, "Shade");
    expect(await save(PLAIN, f, 0)).toMatchObject({ ok: true });
    expect(await revertToOriginal(PLAIN, 1, admin)).toMatchObject({ ok: true });
    expect(await getParcel(PLAIN)).toEqual(original(PLAIN));
  });

  it("undoes an entry from before this ticket, whose snapshots have neither field", async () => {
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
});

describe("the database", () => {
  const insert = "INSERT INTO option_emissions (parcel_id, option_id, source, tonnes_co2e, reason) VALUES ($1, $2, $3, $4, $5)";

  it.each([
    ["a negative figure", ["operations", "-1", "x"], "option_emissions_tonnes_range"],
    ["NaN", ["operations", "NaN", "x"], "option_emissions_tonnes_range"],
    ["an unknown source", ["transport", "1", "x"], "option_emissions_source_known"],
    ["a blank reason", ["operations", "1", " \t"], "option_emissions_reason_not_blank"],
  ])("refuses %s", async (_name, values, constraint) => {
    await expect(owner.query(insert, [PLAIN, PLAIN_OPTION, ...values])).rejects.toMatchObject({ constraint });
  });

  it("refuses another parcel's evidence, and a repeated citation", async () => {
    await owner.query("INSERT INTO evidence (parcel_id, id, sort_order, description, source) VALUES ($1, 'E90', 90, 'd', 's')", [ESTIMATED]);
    await owner.query(insert, [PLAIN, PLAIN_OPTION, "operations", "1", "x"]);
    const cite = "INSERT INTO emission_evidence (parcel_id, option_id, source, position, evidence_id) VALUES ($1, $2, 'operations', $3, $4)";
    await expect(owner.query(cite, [PLAIN, PLAIN_OPTION, 0, "E90"])).rejects.toMatchObject({ constraint: "emission_evidence_same_parcel" });
    await owner.query(cite, [PLAIN, PLAIN_OPTION, 0, "E1"]);
    await expect(owner.query(cite, [PLAIN, PLAIN_OPTION, 1, "E1"])).rejects.toMatchObject({ constraint: "emission_evidence_cited_once" });
  });
});
