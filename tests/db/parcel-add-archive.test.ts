import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getActionRows, resetActionRows, updateActionRow } from "../../lib/db/actions";
import { closePool } from "../../lib/db/client";
import { getNavCounts } from "../../lib/db/nav-counts";
import {
  ALREADY_ARCHIVED_MESSAGE,
  archiveParcel,
  CANNOT_UNDO_MESSAGE,
  createParcel,
  EDIT_CONFLICT_MESSAGE,
  getParcelForEdit,
  getParcelList,
  NO_FREE_ID_MESSAGE,
  NOT_ARCHIVED_MESSAGE,
  restoreParcel,
  revertToOriginal,
  saveParcelFacts,
  saveParcelOptions,
  undoLatestChange,
} from "../../lib/db/parcel-edits";
import { getParcel, getParcels } from "../../lib/db/parcels";
import { emptyNewParcelForm, factsToForm, newParcel, optionsToForm, validateNewParcelForm, type NewParcelForm } from "../../lib/parcel-edit";
import type { Parcel } from "../../lib/types";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 39: adding, archiving and restoring parcels (ARCHITECTURE.md §9.2,
// §9.5, §10.7, D27). Runs as a login in `dland_app`, the app role, so the
// grants in 0009_parcel_add_archive.sql are tested too.

let db: TestDatabase;
let owner: Client;
let fixture: Parcel[];
let admin: string;

const ID = "DL-SEL-001";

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
  // Back to the seeded data before each test: no added parcels, no archive marks.
  await seed(owner, fixture, { discardEdits: true });
});

/** A full Add form for a Selangor parcel. */
function addForm(overrides: Partial<NewParcelForm> = {}): NewParcelForm {
  return {
    ...emptyNewParcelForm(),
    state: "Selangor",
    district: "Klang",
    ministry: "KKR",
    areaHa: "2.5",
    utilisation: "idle",
    titleStatus: "Registered (synthetic)",
    annualHoldingCostMyr: "",
    indicativeValueMyr: "",
    lat: "3.1",
    lng: "101.5",
    ...overrides,
  };
}

/** The next free Selangor number in the fixture. */
function nextSelangorId(): string {
  const max = Math.max(...fixture.filter((p) => p.id.startsWith("DL-SEL-")).map((p) => Number(p.id.slice(-3))));
  return `DL-SEL-${String(max + 1).padStart(3, "0")}`;
}

async function logEntries(id: string) {
  const { rows } = await owner.query(
    `SELECT event, before, after, summary, changed_by FROM change_log WHERE entity_id = $1 ORDER BY id`,
    [id],
  );
  return rows as { event: string; before: Parcel | null; after: Parcel; summary: string; changed_by: string | null }[];
}

async function parcelRow(id: string) {
  const { rows } = await owner.query(
    `SELECT version, synthetic, estimate_of, created_by, archived_at IS NOT NULL AS archived, archived_by FROM parcels WHERE id = $1`,
    [id],
  );
  return rows[0] as { version: number; synthetic: boolean; estimate_of: string | null; created_by: string | null; archived: boolean; archived_by: string | null } | undefined;
}

async function countRows(): Promise<Record<string, number>> {
  const tables = ["parcels", "evidence", "options", "option_checks", "option_ratings", "change_log"];
  const counts: Record<string, number> = {};
  for (const t of tables) counts[t] = (await owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`)).rows[0]!.n;
  return counts;
}

describe("createParcel", () => {
  it("adds the parcel with the next free ID for its state, its rows and one `create` entry with no `before`", async () => {
    const id = nextSelangorId();
    const result = await createParcel(addForm(), admin);
    expect(result).toMatchObject({ ok: true, id, version: 0 });

    const valid = validateNewParcelForm(addForm());
    if (!valid.ok) throw new Error("form should be valid");
    const expected = newParcel(id, "Selangor", valid.data.facts);
    expect(await getParcel(id)).toEqual(expected);
    expect(await parcelRow(id)).toEqual({ version: 0, synthetic: true, estimate_of: null, created_by: admin, archived: false, archived_by: null });

    const entries = await logEntries(id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ event: "create", before: null, changed_by: admin });
    expect(entries[0]!.after).toEqual(expected);
    expect(entries[0]!.summary).toMatch(new RegExp(`^Added ${id}: Selangor, KKR, 2.5 ha`));

    const forEdit = await getParcelForEdit(id);
    expect(forEdit).toMatchObject({ version: 0, original: null, addedInApp: true, hasSavedAction: false, updatedBy: "Aisha Rahman" });
    expect(forEdit!.history.map((h) => h.event)).toEqual(["create"]);
  });

  it("gives two adds in the same state at once two different IDs", async () => {
    const results = await Promise.all([createParcel(addForm(), admin), createParcel(addForm({ district: "Gombak" }), admin)]);
    const ids = results.map((r) => (r.ok ? r.id : null));
    expect(ids.every((id) => id !== null)).toBe(true);
    expect(new Set(ids).size).toBe(2);
  });

  it("never reuses the ID of an archived parcel", async () => {
    const first = await createParcel(addForm(), admin);
    if (!first.ok) throw new Error("add failed");
    expect((await archiveParcel(first.id, 0, admin)).ok).toBe(true);
    const second = await createParcel(addForm(), admin);
    expect(second.ok && second.id).not.toBe(first.id);
    expect(second.ok && Number(second.id.slice(-3))).toBe(Number(first.id.slice(-3)) + 1);
  });

  it("writes nothing for an invalid form, with each field's message", async () => {
    const before = await countRows();
    const result = await createParcel(addForm({ state: "Atlantis", areaHa: "0" }), admin);
    expect(result).toMatchObject({ ok: false, reason: "invalid", errors: { state: expect.any(String), areaHa: expect.any(String) } });
    expect(await createParcel("not a form", admin)).toMatchObject({ ok: false, reason: "invalid" });
    expect(await countRows()).toEqual(before);
  });

  it("is refused when the state has no free ID left", async () => {
    // Perlis holds DL-PLS-001 and -002; take 999 as the owner, as a seed could.
    await owner.query(
      `INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation) VALUES ('DL-PLS-999', 'Perlis', 'Kangar', 'KKR', 1, 'idle')`,
    );
    const before = await countRows();
    expect(await createParcel(addForm({ state: "Perlis", lat: "", lng: "" }), admin)).toEqual({
      ok: false,
      reason: "refused",
      message: NO_FREE_ID_MESSAGE,
    });
    expect(await countRows()).toEqual(before);
  });

  it("lets the new parcel be edited, and an edit be undone", async () => {
    const added = await createParcel(addForm(), admin);
    if (!added.ok) throw new Error("add failed");
    const parcel = (await getParcel(added.id))!;
    expect(await saveParcelFacts(added.id, { ...factsToForm(parcel), district: "Gombak", version: 0 }, admin)).toMatchObject({ ok: true });
    const forEdit = (await getParcelForEdit(added.id))!;
    expect(await undoLatestChange(added.id, forEdit.history[0]!.id, admin)).toMatchObject({ ok: true });
    expect((await getParcel(added.id))!.district).toBe("Klang");
  });
});

describe("archiveParcel and restoreParcel", () => {
  it("hides an archived parcel from every read, and restore brings it back unchanged", async () => {
    const parcels = (await getParcels()).length;
    const counts = await getNavCounts(false);
    const before = await getParcel(ID);

    expect(await archiveParcel(ID, 0, admin)).toMatchObject({ ok: true, version: 1 });
    expect(await getParcel(ID)).toBeNull();
    expect((await getParcels()).map((p) => p.id)).not.toContain(ID);
    expect((await getParcels()).length).toBe(parcels - 1);
    expect((await getNavCounts(false)).parcels).toBe(counts.parcels! - 1);
    expect(await getParcelForEdit(ID)).toBeNull();
    expect((await getParcelList("active")).map((p) => p.id)).not.toContain(ID);
    expect(await getParcelList("archived")).toEqual([
      expect.objectContaining({ id: ID, version: 1, changedBy: "Aisha Rahman", changedAt: expect.any(String) }),
    ]);
    expect(await parcelRow(ID)).toMatchObject({ archived: true, archived_by: admin, version: 1 });

    expect(await restoreParcel(ID, 1, admin)).toMatchObject({ ok: true, version: 2 });
    expect(await getParcel(ID)).toEqual(before);
    expect((await getParcels()).length).toBe(parcels);
    expect(await parcelRow(ID)).toMatchObject({ archived: false, archived_by: null, version: 2 });
    expect(await getParcelList("archived")).toEqual([]);

    const entries = await logEntries(ID);
    expect(entries.map((e) => [e.event, e.changed_by])).toEqual([
      ["archive", admin],
      ["restore", admin],
    ]);
    for (const e of entries) {
      expect(e.before).toEqual(before);
      expect(e.after).toEqual(before);
    }
  });

  it("archives an estimated lot too", async () => {
    expect(await archiveParcel("DL-WPK-041", 0, admin)).toMatchObject({ ok: true });
    expect(await getParcel("DL-WPK-041")).toBeNull();
  });

  it("refuses an archive from a stale version, a second archive and a restore of an active parcel, writing nothing", async () => {
    expect(await archiveParcel(ID, 5, admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await restoreParcel(ID, 0, admin)).toEqual({ ok: false, reason: "refused", message: NOT_ARCHIVED_MESSAGE });
    expect(await logEntries(ID)).toEqual([]);
    await archiveParcel(ID, 0, admin);
    expect(await archiveParcel(ID, 1, admin)).toEqual({ ok: false, reason: "refused", message: ALREADY_ARCHIVED_MESSAGE });
    expect(await restoreParcel(ID, 0, admin)).toEqual({ ok: false, reason: "conflict", message: EDIT_CONFLICT_MESSAGE });
    expect(await logEntries(ID)).toHaveLength(1);
    expect(await archiveParcel("DL-XXX-000", 0, admin)).toEqual({ ok: false, reason: "not_found" });
  });

  it("lets only one of two archives from the same version succeed", async () => {
    const results = await Promise.all([archiveParcel(ID, 0, admin), archiveParcel(ID, 0, admin)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await logEntries(ID)).toHaveLength(1);
  });

  it("treats an archived parcel as not found for an edit, undo and revert", async () => {
    const parcel = (await getParcel(ID))!;
    await saveParcelFacts(ID, { ...factsToForm(parcel), district: "Klang", version: 0 }, admin);
    const latest = (await getParcelForEdit(ID))!.history[0]!.id;
    await archiveParcel(ID, 1, admin);
    const notFound = { ok: false, reason: "not_found" };
    expect(await saveParcelFacts(ID, { ...factsToForm(parcel), district: "Gombak", version: 2 }, admin)).toEqual(notFound);
    expect(await saveParcelOptions(ID, { ...optionsToForm(parcel), version: 2 }, admin)).toEqual(notFound);
    expect(await undoLatestChange(ID, latest, admin)).toEqual(notFound);
    expect(await revertToOriginal(ID, 2, admin)).toEqual(notFound);
    expect((await logEntries(ID)).map((e) => e.event)).toEqual(["update", "archive"]);
  });

  it("refuses to undo an add, an archive or a restore", async () => {
    const added = await createParcel(addForm(), admin);
    if (!added.ok) throw new Error("add failed");
    expect(await undoLatestChange(added.id, added.entryId, admin)).toEqual({ ok: false, reason: "refused", message: CANNOT_UNDO_MESSAGE });

    await archiveParcel(ID, 0, admin);
    const restored = await restoreParcel(ID, 1, admin);
    if (!restored.ok) throw new Error("restore failed");
    expect(await undoLatestChange(ID, restored.entryId, admin)).toEqual({ ok: false, reason: "refused", message: CANNOT_UNDO_MESSAGE });
    expect((await logEntries(ID)).map((e) => e.event)).toEqual(["archive", "restore"]);
  });
});

describe("an archived parcel's saved action tracker row", () => {
  async function saveRow(version = 0) {
    return updateActionRow(
      {
        parcelId: ID,
        responsibleAgency: "KPM",
        nextAction: "Confirm the current use",
        approvalStatus: "in_consultation",
        dueDate: "",
        reviewTrigger: "Site visit completed",
        version,
      },
      admin,
    );
  }

  it("is kept, not listed with the parcels, not saveable and not cleared by a reset; restore shows it again", async () => {
    expect((await saveRow()).ok).toBe(true);
    expect((await getParcelForEdit(ID))!.hasSavedAction).toBe(true);
    await archiveParcel(ID, 0, admin);
    expect((await logEntries(ID))[0]!.summary).toMatch(/its saved action tracker row is kept/);

    // Kept in the table; the tracker shows rows for listed parcels only.
    expect((await getActionRows()).map((r) => r.parcelId)).toContain(ID);
    expect((await getParcels()).map((p) => p.id)).not.toContain(ID);
    expect(await saveRow(1)).toMatchObject({ ok: false, reason: "invalid", errors: { parcelId: expect.any(String) } });
    await resetActionRows(admin);
    expect((await getActionRows()).map((r) => r.parcelId)).toEqual([ID]);

    await restoreParcel(ID, 1, admin);
    expect((await getActionRows()).find((r) => r.parcelId === ID)).toMatchObject({ version: 1, nextAction: "Confirm the current use" });
  });
});

describe("the seed", () => {
  it("with --discard-edits removes added parcels and archive marks, and still round-trips parcels.json", async () => {
    const added = await createParcel(addForm(), admin);
    if (!added.ok) throw new Error("add failed");
    await archiveParcel(ID, 0, admin);
    await seed(owner, fixture, { discardEdits: true });
    expect(await getParcel(added.id)).toBeNull();
    expect(await parcelRow(added.id)).toBeUndefined();
    // getParcels() orders by ID (C collation); the file need not.
    expect(await getParcels()).toEqual([...fixture].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
    expect((await owner.query("SELECT count(*)::int AS n FROM parcels WHERE archived_at IS NOT NULL OR created_by IS NOT NULL")).rows).toEqual([
      { n: 0 },
    ]);
  });
});

describe("the change log's shape (0009)", () => {
  it("refuses a `create` entry with a `before`, and any other parcel entry without one", async () => {
    const parcel = JSON.stringify({ id: ID });
    await expect(
      owner.query(`INSERT INTO change_log (entity, entity_id, event, before, after, summary) VALUES ('parcel', $1, 'create', $2, $2, 'x')`, [ID, parcel]),
    ).rejects.toThrow(/change_log_parcel_shape/);
    await expect(
      owner.query(`INSERT INTO change_log (entity, entity_id, event, before, after, summary) VALUES ('parcel', $1, 'archive', NULL, $2, 'x')`, [ID, parcel]),
    ).rejects.toThrow(/change_log_parcel_shape/);
    await expect(
      owner.query(`INSERT INTO change_log (entity, entity_id, event, before, after, summary) VALUES ('parcel', $1, 'delete', $2, $2, 'x')`, [ID, parcel]),
    ).rejects.toThrow(/change_log_event_known/);
  });

  it("refuses an archiver on a parcel that is not archived", async () => {
    await expect(owner.query("UPDATE parcels SET archived_by = $1 WHERE id = $2", [admin, ID])).rejects.toThrow(
      /parcels_archived_by_only_if_archived/,
    );
  });
});
