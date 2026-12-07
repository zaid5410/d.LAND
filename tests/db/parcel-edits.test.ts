import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import {
  ALREADY_ORIGINAL_MESSAGE,
  EDIT_CONFLICT_MESSAGE,
  ESTIMATED_LOT_MESSAGE,
  getParcelForEdit,
  NO_ORIGINAL_MESSAGE,
  revertToOriginal,
  saveParcelFacts,
  UNDO_NOT_LATEST_MESSAGE,
  undoLatestChange,
} from "../../lib/db/parcel-edits";
import { getParcel, getParcels } from "../../lib/db/parcels";
import { factsToForm, NOTHING_CHANGED, type FactsEditInput } from "../../lib/parcel-edit";
import type { Parcel } from "../../lib/types";
import { readFixture, seed, SeedEditsError } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 37: editing a parcel's facts, with history, undo and revert
// (ARCHITECTURE.md §9.2, §9.3, §10.7, D27). Runs as a login in `dland_app`,
// the app role, so the grants in 0007_parcel_edits.sql are tested too.

let db: TestDatabase;
let owner: Client;
let fixture: Parcel[];
/** The signed-in administrator every change is made as. */
let admin: string;

const ID = "DL-SEL-001";
const ESTIMATED_ID = "DL-WPK-041";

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
  // Back to the seeded data before each test.
  await seed(owner, fixture, { discardEdits: true });
});

function original(id: string): Parcel {
  return fixture.find((p) => p.id === id)!;
}

/** The Facts form of the seeded parcel, with changes, at `version`. */
function form(changes: Partial<FactsEditInput> = {}, id = ID): FactsEditInput {
  return { ...factsToForm(original(id)), version: 0, ...changes };
}

async function logEntries(id = ID) {
  const { rows } = await owner.query(
    `SELECT id::text AS id, entity, entity_id, event, before, after, summary, undoes::text AS undoes, changed_by
       FROM change_log WHERE entity_id = $1 ORDER BY change_log.id`,
    [id],
  );
  return rows as {
    id: string;
    entity: string;
    entity_id: string;
    event: string;
    before: Parcel;
    after: Parcel;
    summary: string;
    undoes: string | null;
    changed_by: string | null;
  }[];
}

async function versionOf(id = ID): Promise<number> {
  const { rows } = await owner.query<{ version: number }>("SELECT version FROM parcels WHERE id = $1", [id]);
  return rows[0]!.version;
}

describe("saveParcelFacts", () => {
  it("updates the facts, adds 1 to the version and logs the whole parcel before and after, with the editor", async () => {
    const result = await saveParcelFacts(ID, form({ titleStatus: "Registered (synthetic)", areaHa: "4.25" }), admin);
    expect(result).toMatchObject({ ok: true, version: 1 });

    const parcel = await getParcel(ID);
    expect(parcel).toEqual({ ...original(ID), titleStatus: "Registered (synthetic)", areaHa: 4.25 });
    expect(await versionOf()).toBe(1);

    const entries = await logEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      entity: "parcel",
      entity_id: ID,
      event: "update",
      summary: "Area: 4.2 ha → 4.25 ha; Title status: Federal land, reserved for education (synthetic) → Registered (synthetic)",
      undoes: null,
      changed_by: admin,
    });
    expect(entries[0]!.before).toEqual(original(ID));
    expect(entries[0]!.after).toEqual(parcel);

    const updated = await owner.query("SELECT updated_by, updated_at IS NOT NULL AS stamped FROM parcels WHERE id = $1", [ID]);
    expect(updated.rows[0]).toEqual({ updated_by: admin, stamped: true });
  });

  it("stores blanks as null, never 0 or empty text", async () => {
    await saveParcelFacts(ID, form({ titleStatus: "", annualHoldingCostMyr: "", indicativeValueMyr: "", lat: "", lng: "" }), admin);
    expect(await getParcel(ID)).toMatchObject({ titleStatus: null, annualHoldingCostMyr: null, indicativeValueMyr: null, location: null });
  });

  it("lets only one of two saves from the same version succeed", async () => {
    const results = await Promise.all([
      saveParcelFacts(ID, form({ district: "Klang" }), admin),
      saveParcelFacts(ID, form({ district: "Gombak" }), admin),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE }]);
    expect(await logEntries()).toHaveLength(1);
    expect(await versionOf()).toBe(1);
  });

  it("refuses a save from an old version, even with a bad field", async () => {
    await saveParcelFacts(ID, form({ district: "Klang" }), admin);
    expect(await saveParcelFacts(ID, form({ district: "Gombak" }), admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await saveParcelFacts(ID, form({ areaHa: "0" }), admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect((await getParcel(ID))!.district).toBe("Klang");
  });

  it.each([
    ["a zero area", { areaHa: "0" }, "areaHa"],
    ["a point outside the state", { lat: "1.5", lng: "103.7" }, "location"],
    ["an unknown ministry", { ministry: "XYZ" }, "ministry"],
  ] as const)("writes nothing for %s, and says which field", async (_label, changes, field) => {
    const result = await saveParcelFacts(ID, form(changes), admin);
    expect(result.ok === false && result.reason === "invalid" && Object.keys(result.errors)).toEqual([field]);
    expect(await getParcel(ID)).toEqual(original(ID));
    expect(await logEntries()).toEqual([]);
    expect(await versionOf()).toBe(0);
  });

  it("refuses a save that changes nothing", async () => {
    expect(await saveParcelFacts(ID, form(), admin)).toEqual({ ok: false, reason: "invalid", errors: { form: NOTHING_CHANGED } });
    expect(await logEntries()).toEqual([]);
  });

  it("refuses any save to an estimated lot (D25), and writes nothing", async () => {
    const result = await saveParcelFacts(ESTIMATED_ID, form({ titleStatus: "Registered (synthetic)" }, ESTIMATED_ID), admin);
    expect(result).toEqual({ ok: false, reason: "refused", message: ESTIMATED_LOT_MESSAGE });
    expect(await getParcel(ESTIMATED_ID)).toEqual(original(ESTIMATED_ID));
    expect(await logEntries(ESTIMATED_ID)).toEqual([]);
  });

  it.each([["DL-XXX-999"], [""], [42], ["x".repeat(65)], [null]])("reports an unknown parcel %j as not found", async (id) => {
    expect(await saveParcelFacts(id, form(), admin)).toEqual({ ok: false, reason: "not_found" });
  });

  it("cannot be used to change anything but the facts", async () => {
    const result = await saveParcelFacts(ID, { ...form({ district: "Klang" }), state: "Johor" }, admin);
    expect(result.ok).toBe(false);
    expect(await getParcel(ID)).toEqual(original(ID));
  });

  it("shows the change on every screen's data", async () => {
    await saveParcelFacts(ID, form({ areaHa: "5" }), admin);
    const all = await getParcels();
    expect(all.find((p) => p.id === ID)!.areaHa).toBe(5);
  });
});

describe("undoLatestChange", () => {
  it("restores the facts as they were before the latest change, and records which entry it undid", async () => {
    await saveParcelFacts(ID, form({ district: "Klang" }), admin);
    await saveParcelFacts(ID, form({ district: "Klang", areaHa: "6", version: 1 }), admin);
    const [first, second] = await logEntries();

    const result = await undoLatestChange(ID, second!.id, admin);
    expect(result).toMatchObject({ ok: true, version: 3 });
    expect(await getParcel(ID)).toEqual({ ...original(ID), district: "Klang" });

    const entries = await logEntries();
    expect(entries).toHaveLength(3);
    expect(entries[2]).toMatchObject({ event: "undo", undoes: second!.id, changed_by: admin, summary: `Undid change ${second!.id}: Area: 6 ha → 4.2 ha` });

    // The entry before is no longer the latest, so it cannot be undone on its own.
    expect(await undoLatestChange(ID, first!.id, admin)).toEqual({ ok: false, reason: "conflict", message: UNDO_NOT_LATEST_MESSAGE });
    // An undo is itself the latest change, so it can be undone.
    expect(await undoLatestChange(ID, entries[2]!.id, admin)).toMatchObject({ ok: true });
    expect((await getParcel(ID))!.areaHa).toBe(6);
  });

  it("refuses an older entry, a malformed entry ID and another parcel's entry, and writes nothing", async () => {
    await saveParcelFacts(ID, form({ district: "Klang" }), admin);
    await saveParcelFacts("DL-PJY-030", form({ district: "Presint 1" }, "DL-PJY-030"), admin);
    const [mine] = await logEntries();
    const [theirs] = await logEntries("DL-PJY-030");
    for (const entryId of [theirs!.id, "0", "-1", "abc", 7, null, "99999999999999999999"]) {
      expect(await undoLatestChange(ID, entryId, admin)).toEqual({ ok: false, reason: "conflict", message: UNDO_NOT_LATEST_MESSAGE });
    }
    expect(await undoLatestChange("DL-XXX-999", mine!.id, admin)).toEqual({ ok: false, reason: "not_found" });
    expect(await logEntries()).toHaveLength(1);
  });

  it("refuses when the parcel has no changes", async () => {
    expect(await undoLatestChange(ID, "1", admin)).toEqual({ ok: false, reason: "conflict", message: UNDO_NOT_LATEST_MESSAGE });
  });

  it("finds the latest entry by number, not as text, when its ID has more digits (9, then 10)", async () => {
    await owner.query("ALTER TABLE change_log ALTER COLUMN id RESTART WITH 9");
    await saveParcelFacts(ID, form({ district: "Klang" }), admin);
    await saveParcelFacts(ID, form({ district: "Klang", areaHa: "6", version: 1 }), admin);
    const [first, second] = await logEntries();
    expect([first!.id, second!.id]).toEqual(["9", "10"]);

    expect(await undoLatestChange(ID, first!.id, admin)).toEqual({ ok: false, reason: "conflict", message: UNDO_NOT_LATEST_MESSAGE });
    expect(await undoLatestChange(ID, second!.id, admin)).toMatchObject({ ok: true, version: 3 });
    expect((await getParcel(ID))!.areaHa).toBe(original(ID).areaHa);
  });
});

describe("revertToOriginal", () => {
  it("restores the seeded facts as a revert entry", async () => {
    await saveParcelFacts(ID, form({ district: "Klang", titleStatus: "" }), admin);
    const result = await revertToOriginal(ID, 1, admin);
    expect(result).toMatchObject({ ok: true, version: 2 });
    expect(await getParcel(ID)).toEqual(original(ID));
    const entries = await logEntries();
    expect(entries[1]).toMatchObject({
      event: "revert",
      undoes: null,
      summary: "Reverted to original: District: Klang → Petaling; Title status: Not recorded → Federal land, reserved for education (synthetic)",
    });
  });

  it("is refused when the parcel already matches its original, or from an old version", async () => {
    expect(await revertToOriginal(ID, 0, admin)).toEqual({ ok: false, reason: "refused", message: ALREADY_ORIGINAL_MESSAGE });
    await saveParcelFacts(ID, form({ district: "Klang" }), admin);
    expect(await revertToOriginal(ID, 0, admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await revertToOriginal(ID, "1", admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await logEntries()).toHaveLength(1);
  });

  it("is refused for a parcel with no original", async () => {
    await owner.query("DELETE FROM parcel_originals WHERE parcel_id = $1", [ID]);
    await saveParcelFacts(ID, form({ district: "Klang" }), admin);
    expect(await revertToOriginal(ID, 1, admin)).toEqual({ ok: false, reason: "refused", message: NO_ORIGINAL_MESSAGE });
  });
});

describe("getParcelForEdit", () => {
  it("returns the parcel, its version, last editor, original and history, newest first", async () => {
    await saveParcelFacts(ID, form({ district: "Klang" }), admin);
    await revertToOriginal(ID, 1, admin);
    const data = await getParcelForEdit(ID);
    expect(data).toMatchObject({ version: 2, updatedBy: "Aisha Rahman", original: original(ID), moreHistory: false });
    expect(data!.parcel).toEqual(original(ID));
    expect(data!.history.map((h) => [h.event, h.changedBy])).toEqual([
      ["revert", "Aisha Rahman"],
      ["update", "Aisha Rahman"],
    ]);
  });

  it("shows a deleted editor as not recorded, and an unknown parcel as null", async () => {
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash, role, status) VALUES ('gone@example.test', 'Gone', 'scrypt$x', 'admin', 'active') RETURNING id`,
    );
    await saveParcelFacts(ID, form({ district: "Klang" }), rows[0]!.id);
    await owner.query("DELETE FROM users WHERE id = $1", [rows[0]!.id]);
    const data = await getParcelForEdit(ID);
    expect(data).toMatchObject({ updatedBy: null });
    expect(data!.history[0]!.changedBy).toBeNull();
    expect(await getParcelForEdit("DL-XXX-999")).toBeNull();
  });
});

describe("seeding with saved edits (§9.3)", () => {
  it("writes each parcel as its original", async () => {
    const { rows } = await owner.query<{ data: Parcel }>("SELECT data FROM parcel_originals ORDER BY parcel_id COLLATE \"C\"");
    expect(rows.map((r) => r.data)).toEqual([...fixture].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  });

  it("refuses while the change log has entries, changing nothing, and replaces them with --discard-edits", async () => {
    await saveParcelFacts(ID, form({ district: "Klang" }), admin);
    const error = await seed(owner, fixture).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SeedEditsError);
    expect((error as Error).message).toMatch(/1 saved change made in the app.*--discard-edits.*Nothing was changed/);
    expect((await getParcel(ID))!.district).toBe("Klang");
    expect(await logEntries()).toHaveLength(1);

    const summary = await seed(owner, fixture, { discardEdits: true });
    expect(summary.discardedEdits).toBe(1);
    expect(await getParcel(ID)).toEqual(original(ID));
    expect(await logEntries()).toEqual([]);
    expect(await versionOf()).toBe(0);
  });
});
