import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import {
  ALREADY_ORIGINAL_MESSAGE,
  EDIT_CONFLICT_MESSAGE,
  ESTIMATED_LOT_MESSAGE,
  getParcelForEdit,
  revertToOriginal,
  saveParcelEdit,
  saveParcelFacts,
  saveParcelOptions,
  undoLatestChange,
} from "../../lib/db/parcel-edits";
import { getParcel, getParcels } from "../../lib/db/parcels";
import {
  factsToForm,
  newEvidenceForm,
  newOptionForm,
  NOTHING_TO_SAVE,
  optionsToForm,
  type OptionsEditInput,
} from "../../lib/parcel-edit";
import type { Parcel } from "../../lib/types";
import { readFixture, seed, type SeedRows, toRows } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 38: editing a parcel's options, checks, ratings and evidence through
// the one write path (ARCHITECTURE.md §9.4, §10.7, D27). Runs as a login in
// `dland_app`, the app role, so the grants in 0008_parcel_option_edits.sql
// are tested too.

let db: TestDatabase;
let owner: Client;
let fixture: Parcel[];
let admin: string;

const ID = "DL-SEL-001";
const ESTIMATED_ID = "DL-WPK-041";
const CHILD_TABLES = Object.keys(toRows([])).filter((t) => t !== "parcels") as (keyof SeedRows)[];

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  fixture = (await readFixture()) as Parcel[];
  await seed(owner, fixture);
  process.env.DATABASE_URL = await db.createAppLogin();
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, role, status, activated_at)
     VALUES ('admin38@example.test', 'Aisha Rahman', 'scrypt$test', 'admin', 'active', now()) RETURNING id`,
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

function original(id = ID): Parcel {
  return structuredClone(fixture.find((p) => p.id === id)!);
}

/** The Options and evidence form of the seeded parcel, at `version`, with `change` applied. */
function form(change: (f: OptionsEditInput) => void = () => {}, id = ID, version = 0): OptionsEditInput {
  const input = { ...optionsToForm(original(id)), version };
  change(input);
  return input;
}

async function logEntries(id = ID) {
  const { rows } = await owner.query(
    "SELECT id::text AS id, event, before, after, summary, undoes::text AS undoes, changed_by FROM change_log WHERE entity_id = $1 ORDER BY change_log.id",
    [id],
  );
  return rows as { id: string; event: string; before: Parcel; after: Parcel; summary: string; undoes: string | null; changed_by: string | null }[];
}

async function versionOf(id = ID): Promise<number> {
  const { rows } = await owner.query<{ version: number }>("SELECT version FROM parcels WHERE id = $1", [id]);
  return rows[0]!.version;
}

/** Every row of every table under `parcels`, for the whole database, to show nothing was written. */
async function snapshot(): Promise<string> {
  const parts: unknown[] = [];
  for (const table of ["parcels", ...CHILD_TABLES, "change_log", "action_rows"]) {
    const { rows } = await owner.query(`SELECT * FROM ${table} ORDER BY 1, 2`);
    parts.push(rows);
  }
  return JSON.stringify(parts);
}

describe("saveParcelOptions", () => {
  it("replaces the child rows, adds 1 to the version and appends one update entry with the whole parcel", async () => {
    const result = await saveParcelOptions(
      ID,
      form((f) => {
        f.options[1]!.checks[3]!.status = "unknown";
        f.options[1]!.ratings.readiness.value = "2";
        f.evidence.push({ ...newEvidenceForm("new-1"), description: "Site note (synthetic)", source: "Invented", asOf: "2026-12-01" });
        f.options[1]!.checks[3]!.evidence.push("new-1");
      }),
      admin,
    );
    expect(result).toMatchObject({ ok: true, version: 1 });

    const expected = original();
    expected.options[1]!.checks[3]!.status = "unknown";
    expected.options[1]!.ratings.readiness.value = 2;
    expected.evidence.push({ id: "E7", description: "Site note (synthetic)", source: "Invented", asOf: "2026-12-01", synthetic: true });
    expected.options[1]!.checks[3]!.evidenceIds.push("E7");

    expect(await getParcel(ID)).toEqual(expected);
    expect(await versionOf()).toBe(1);
    const entries = await logEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ event: "update", changed_by: admin, undoes: null, before: original(), after: expected });
    expect(entries[0]!.summary).toContain("Evidence E7 added");
    expect(entries[0]!.summary).toContain(`Option ${expected.options[1]!.id}: Planning restrictions: Pass → Unknown`);
  });

  it("adds and removes options, and the parcel reads back exactly as drafted", async () => {
    const result = await saveParcelOptions(
      ID,
      form((f) => {
        f.options.splice(2, 1);
        f.options.push(newOptionForm("new-1", "repurpose"));
      }),
      admin,
    );
    expect(result.ok).toBe(true);
    const stored = (await getParcel(ID))!;
    expect(stored.options.map((o) => o.id)).toEqual([
      ...original().options.filter((_, i) => i !== 2).map((o) => o.id),
      "DL-SEL-001-repurpose-2",
    ]);
    expect(stored.options.at(-1)!.checks.every((c) => c.status === "unknown")).toBe(true);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM option_ratings WHERE parcel_id = $1 AND option_id = $2", [
      ID,
      original().options[2]!.id,
    ]);
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("lets two saves from the same version: exactly one succeeds, a facts save and an options save included", async () => {
    const results = await Promise.all([
      saveParcelOptions(ID, form((f) => void (f.options[0]!.ratings.readiness.value = "1")), admin),
      saveParcelFacts(ID, { ...factsToForm(original()), district: "Klang", version: 0 }, admin),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE }]);
    expect(await versionOf()).toBe(1);
    expect(await logEntries()).toHaveLength(1);

    const again = await Promise.all([
      saveParcelOptions(ID, form((f) => void (f.options[0]!.ratings.readiness.value = "2"), ID, 1), admin),
      saveParcelOptions(ID, form((f) => void (f.options[0]!.ratings.readiness.value = "3"), ID, 1), admin),
    ]);
    expect(again.filter((r) => r.ok)).toHaveLength(1);
    expect(await versionOf()).toBe(2);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["an invalid save", () => saveParcelOptions(ID, form((f) => void (f.options[0]!.ratings.readiness.value = "9")), admin)],
    ["removing evidence that is still cited", () => saveParcelOptions(ID, form((f) => void f.evidence.shift()), admin)],
    ["removing the last option", () => saveParcelOptions(ID, form((f) => void (f.options = [])), admin)],
    ["a save to an unknown parcel", () => saveParcelOptions("DL-XXX-999", form(), admin)],
    ["a save that changes nothing", () => saveParcelOptions(ID, form(), admin)],
    ["a stale version", () => saveParcelOptions(ID, form(() => {}, ID, 7), admin)],
  ])("writes nothing, in any table, for %s", async (_label, save) => {
    const before = await snapshot();
    const result = (await save()) as { ok: boolean };
    expect(result.ok).toBe(false);
    expect(await snapshot()).toBe(before);
  });

  it("says why: field errors, nothing to save, not found and a conflict", async () => {
    expect(await saveParcelOptions(ID, form((f) => void (f.options[0]!.ratings.readiness.value = "9")), admin)).toEqual({
      ok: false,
      reason: "invalid",
      errors: { "options.0.ratings.readiness.value": "Choose a whole number from 0 to 5, or Unknown." },
    });
    expect(await saveParcelOptions(ID, form(), admin)).toEqual({ ok: false, reason: "invalid", errors: { form: NOTHING_TO_SAVE } });
    expect(await saveParcelOptions("DL-XXX-999", form(), admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await saveParcelOptions(ID, form(() => {}, ID, 3), admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
  });

  it("saves an estimated lot's options, and still refuses its facts", async () => {
    const result = await saveParcelOptions(ESTIMATED_ID, form((f) => void (f.options[0]!.ratings.publicNeed.value = "3"), ESTIMATED_ID), admin);
    expect(result.ok).toBe(true);
    expect((await getParcel(ESTIMATED_ID))!.options[0]!.ratings.publicNeed.value).toBe(3);
    const facts = await saveParcelFacts(ESTIMATED_ID, { ...factsToForm(original(ESTIMATED_ID)), titleStatus: "Registered", version: 1 }, admin);
    expect(facts).toEqual({ ok: false, reason: "refused", message: ESTIMATED_LOT_MESSAGE });
  });

  it("leaves a saved action tracker row for the parcel as it was", async () => {
    await owner.query(
      `INSERT INTO action_rows (parcel_id, responsible_agency, next_action, approval_status, review_trigger, version)
       VALUES ($1, 'KPM', 'Confirm current use', 'in_consultation', 'New evidence recorded', 3)`,
      [ID],
    );
    const before = (await owner.query("SELECT * FROM action_rows WHERE parcel_id = $1", [ID])).rows;
    expect((await saveParcelOptions(ID, form((f) => void f.options.pop()), admin)).ok).toBe(true);
    expect((await owner.query("SELECT * FROM action_rows WHERE parcel_id = $1", [ID])).rows).toEqual(before);
  });
});

describe("saveParcelEdit", () => {
  it("saves a whole draft, validated against the stored parcel", async () => {
    const draft = original();
    draft.options[0]!.nextAction = "Confirm the inspection date (synthetic)";
    draft.district = "Klang";
    expect(await saveParcelEdit(ID, draft, 0, admin)).toMatchObject({ ok: true, version: 1 });
    expect(await getParcel(ID)).toEqual(draft);
  });

  it("refuses a draft that changes the state, or one made from a stale version", async () => {
    const draft = { ...original(), state: "Johor" };
    expect(await saveParcelEdit(ID, draft, 0, admin)).toMatchObject({ ok: false, reason: "invalid" });
    expect(await saveParcelEdit(ID, original(), 5, admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await saveParcelEdit(ID, original(), "0", admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await logEntries()).toHaveLength(0);
  });
});

describe("undo and revert over options and evidence", () => {
  it("undo of an options change restores the options and evidence exactly", async () => {
    await saveParcelOptions(
      ID,
      form((f) => {
        f.options.pop();
        f.evidence.push({ ...newEvidenceForm("new-1"), description: "d (synthetic)", source: "s", asOf: "" });
      }),
      admin,
    );
    const [entry] = await logEntries();
    const result = await undoLatestChange(ID, entry!.id, admin);
    expect(result).toMatchObject({ ok: true, version: 2 });
    expect(await getParcel(ID)).toEqual(original());
    const entries = await logEntries();
    expect(entries[1]).toMatchObject({ event: "undo", undoes: entry!.id });
    expect(entries[1]!.summary).toMatch(/^Undid change \d+: /);
  });

  it("revert restores the seeded options, evidence and facts, and is refused when the whole parcel already matches", async () => {
    await saveParcelFacts(ID, { ...factsToForm(original()), district: "Klang", version: 0 }, admin);
    await saveParcelOptions(ID, form((f) => void (f.options[0]!.checks[0]!.status = "fail"), ID, 1), admin);
    // The failed check has a reason already, so it saved.
    expect(await versionOf()).toBe(2);
    expect(await revertToOriginal(ID, 2, admin)).toMatchObject({ ok: true, version: 3 });
    expect(await getParcel(ID)).toEqual(original());
    expect(await revertToOriginal(ID, 3, admin)).toEqual({ ok: false, reason: "refused", message: ALREADY_ORIGINAL_MESSAGE });
  });

  it("refuses undo when the parcel no longer matches the entry (an option changed behind it)", async () => {
    await saveParcelOptions(ID, form((f) => void (f.options[0]!.ratings.readiness.value = "1")), admin);
    const [entry] = await logEntries();
    // Changed outside the app, by the owner, so the change log does not know.
    await owner.query("UPDATE option_ratings SET value = 4 WHERE parcel_id = $1 AND dimension = 'readiness' AND option_id = $2", [
      ID,
      original().options[0]!.id,
    ]);
    expect(await undoLatestChange(ID, entry!.id, admin)).toMatchObject({ ok: false, reason: "refused" });
  });

  it("shows the history and whether the parcel differs from its original on the edit page's read", async () => {
    await saveParcelOptions(ID, form((f) => void (f.options[0]!.ratings.readiness.value = "1")), admin);
    const data = (await getParcelForEdit(ID))!;
    expect(data.version).toBe(1);
    expect(data.original).toEqual(original());
    expect(data.history[0]).toMatchObject({ event: "update", changedBy: "Aisha Rahman" });
  });
});

it("the round trip still deep-equals data/parcels.json after a seed", async () => {
  // The database lists parcels in byte order of their IDs (§9.5).
  const byId = [...fixture].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  expect(await getParcels()).toEqual(byId);
});
