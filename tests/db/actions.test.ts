import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildDefaultActions, mergeActions } from "../../lib/actions";
import { CONFLICT_MESSAGE, getActionRows, resetActionRows, updateActionRow } from "../../lib/db/actions";
import { closePool } from "../../lib/db/client";
import { getParcels } from "../../lib/db/parcels";
import type { ActionEdit } from "../../lib/validation";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 10: saved action tracker edits (ARCHITECTURE.md §10.4, §12.2 "Save an
// action", "Invalid action", "Conflict" and "Reset"). Runs as a login in
// `dland_app`, the app role.

let db: TestDatabase;
let owner: Client;

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  await seed(owner, await readFixture());
  process.env.DATABASE_URL = await db.createAppLogin();
});

afterAll(async () => {
  await closePool();
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  await owner.query("TRUNCATE action_rows, action_history");
});

function edit(overrides: Partial<ActionEdit> = {}): ActionEdit {
  return {
    parcelId: "DL-SEL-001",
    responsibleAgency: "  Ministry of Education (KPM)  ",
    nextAction: "Confirm the current use with the district office",
    approvalStatus: "in_consultation",
    dueDate: "2027-03-31",
    reviewTrigger: "Site visit completed",
    version: 0,
    ...overrides,
  };
}

interface HistoryRow {
  parcel_id: string | null;
  event: string;
  before: unknown;
  after: unknown;
}

async function history(): Promise<HistoryRow[]> {
  const { rows } = await owner.query<HistoryRow>("SELECT parcel_id, event, before, after FROM action_history ORDER BY id");
  return rows;
}

async function storedRows(): Promise<unknown[]> {
  const { rows } = await owner.query("SELECT * FROM action_rows ORDER BY parcel_id");
  return rows;
}

describe("updateActionRow: saving", () => {
  it("saves a default row as version 1, and getActionRows() returns it", async () => {
    const result = await updateActionRow(edit());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.row).toMatchObject({
      parcelId: "DL-SEL-001",
      responsibleAgency: "Ministry of Education (KPM)", // trimmed
      approvalStatus: "in_consultation",
      dueDate: "2027-03-31",
      version: 1,
    });
    expect(new Date(result.row.updatedAt!).toISOString()).toBe(result.row.updatedAt);
    expect(await getActionRows()).toEqual([result.row]);
  });

  it("writes an update entry in action_history with the saved row", async () => {
    const first = await updateActionRow(edit());
    if (!first.ok) throw new Error("first save failed");
    const second = await updateActionRow(edit({ version: 1, approvalStatus: "on_hold", dueDate: null }));
    if (!second.ok) throw new Error("second save failed");

    expect(second.row).toMatchObject({ version: 2, approvalStatus: "on_hold", dueDate: null });
    expect(await history()).toEqual([
      { parcel_id: "DL-SEL-001", event: "update", before: null, after: first.row },
      { parcel_id: "DL-SEL-001", event: "update", before: first.row, after: second.row },
    ]);
  });

  it("keeps rows for different parcels separate, ordered by parcel ID", async () => {
    await updateActionRow(edit({ parcelId: "DL-WPK-002" }));
    await updateActionRow(edit({ parcelId: "DL-JHR-004" }));
    expect((await getActionRows()).map((row) => row.parcelId)).toEqual(["DL-JHR-004", "DL-WPK-002"]);
  });
});

describe("updateActionRow: invalid edits", () => {
  it.each([
    ["an approved status", { approvalStatus: "approved" }, "approvalStatus"],
    ["an impossible date", { dueDate: "2027-02-30" }, "dueDate"],
    ["over-long text", { nextAction: "x".repeat(501) }, "nextAction"],
    ["a blank required field", { responsibleAgency: "   " }, "responsibleAgency"],
    ["an unknown parcel", { parcelId: "DL-XXX-999" }, "parcelId"],
    ["a negative version", { version: -1 }, "version"],
    ["an extra field", { score: 99 }, "form"],
    ["a NUL character in a text field", { nextAction: "Confirm\u0000 use" }, "nextAction"],
    ["a NUL character in the parcel ID", { parcelId: "DL-SEL-001\u0000" }, "parcelId"],
    ["a very long parcel ID", { parcelId: "DL-SEL-001".repeat(100) }, "parcelId"],
  ])("rejects %s with a field error and writes nothing", async (_name, overrides, field) => {
    const result = await updateActionRow({ ...edit(), ...overrides });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("invalid");
    expect(result.errors).toHaveProperty(field);
    expect(await storedRows()).toEqual([]);
    expect(await history()).toEqual([]);
  });

  it.each([null, "DL-SEL-001", 42, []])("rejects a non-object input (%j)", async (input) => {
    const result = await updateActionRow(input);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(await history()).toEqual([]);
  });
});

describe("updateActionRow: a parcel deleted while saving", () => {
  it("returns a parcel field error, not a crash, if a re-seed removes the parcel mid-save", async () => {
    // The owner deletes the parcel in an open transaction. The save sees the
    // parcel (the delete is not committed yet), then waits on the row lock at
    // its insert; once the delete commits, the foreign key rejects the insert.
    await owner.query("BEGIN");
    await owner.query("DELETE FROM parcels WHERE id = 'DL-PRK-005'");
    const saving = updateActionRow(edit({ parcelId: "DL-PRK-005" }));
    for (let waited = 0; ; waited += 20) {
      const { rows } = await owner.query(
        "SELECT 1 FROM pg_stat_activity WHERE application_name = 'dland-app' AND wait_event_type = 'Lock'",
      );
      if (rows.length > 0) break;
      if (waited > 5000) throw new Error("the save never waited on the parcel's lock");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await owner.query("COMMIT");

    expect(await saving).toMatchObject({ ok: false, reason: "invalid", errors: { parcelId: expect.any(String) } });
    expect(await storedRows()).toEqual([]);
    expect(await history()).toEqual([]);
    await seed(owner, await readFixture());
  });
});

describe("updateActionRow: conflicts", () => {
  it("rejects a save from an out-of-date version, and keeps the newer row", async () => {
    await updateActionRow(edit());
    const newer = await updateActionRow(edit({ version: 1, nextAction: "Newer edit" }));
    if (!newer.ok) throw new Error("save failed");

    const stale = await updateActionRow(edit({ version: 1, nextAction: "Stale edit" }));

    expect(stale).toEqual({ ok: false, reason: "conflict", errors: { form: CONFLICT_MESSAGE } });
    expect(await getActionRows()).toEqual([newer.row]);
    expect(await history()).toHaveLength(2);
  });

  it("rejects a save of a default row (version 0) that someone else has saved", async () => {
    await updateActionRow(edit());
    const result = await updateActionRow(edit({ nextAction: "Edited from the default" }));
    expect(result).toMatchObject({ ok: false, reason: "conflict" });
  });

  it("rejects a save from a version that was never stored", async () => {
    expect(await updateActionRow(edit({ version: 7 }))).toMatchObject({ ok: false, reason: "conflict" });
    expect(await updateActionRow(edit({ version: 2 ** 40 }))).toMatchObject({ ok: false, reason: "conflict" });
    expect(await storedRows()).toEqual([]);
  });

  it("lets only one of two simultaneous saves from the same version succeed", async () => {
    const results = await Promise.all([
      updateActionRow(edit({ nextAction: "First" })),
      updateActionRow(edit({ nextAction: "Second" })),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "conflict")).toHaveLength(1);

    await updateActionRow(edit({ version: 1 }));
    const again = await Promise.all([
      updateActionRow(edit({ version: 2, nextAction: "A" })),
      updateActionRow(edit({ version: 2, nextAction: "B" })),
    ]);
    expect(again.filter((r) => r.ok)).toHaveLength(1);
    expect((await getActionRows())[0]?.version).toBe(3);
  });
});

describe("resetActionRows", () => {
  it("empties action_rows, restores the defaults and logs one reset entry", async () => {
    await updateActionRow(edit());
    await updateActionRow(edit({ parcelId: "DL-KDH-003" }));
    const parcels = await getParcels();
    const defaults = buildDefaultActions(parcels);
    expect(mergeActions(defaults, await getActionRows())).not.toEqual(defaults);

    expect(await resetActionRows()).toEqual({ deleted: 2 });

    expect(await getActionRows()).toEqual([]);
    expect(mergeActions(defaults, await getActionRows())).toEqual(defaults);
    const entries = await history();
    expect(entries.filter((e) => e.event === "reset")).toEqual([
      { parcel_id: null, event: "reset", before: null, after: null },
    ]);
  });

  it("logs a reset entry even when nothing was saved", async () => {
    expect(await resetActionRows()).toEqual({ deleted: 0 });
    expect(await history()).toHaveLength(1);
  });

  it("makes a save from before the reset a conflict", async () => {
    await updateActionRow(edit());
    await resetActionRows();
    expect(await updateActionRow(edit({ version: 1 }))).toMatchObject({ ok: false, reason: "conflict" });
    // Saving again from the restored default works.
    expect(await updateActionRow(edit({ version: 0 }))).toMatchObject({ ok: true, row: { version: 1 } });
  });
});
