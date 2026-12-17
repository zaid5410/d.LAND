import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import { createParcel, revertToOriginal, saveParcelFacts, undoLatestChange } from "../../lib/db/parcel-edits";
import { getParcel } from "../../lib/db/parcels";
import { emptyNewParcelForm, factsToForm, type FactsEditInput } from "../../lib/parcel-edit";
import type { Parcel } from "../../lib/types";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 44 (ARCHITECTURE.md §9.2, §10.10, §16, D30): a parcel's reference to
// its land record in the mock MyLAND source. Saved through the one parcel
// write path as a fact, so it is logged, undone and reverted like any fact.
// Runs as a login in `dland_app`, so the grant in 0014 is tested too.

let db: TestDatabase;
let owner: Client;
let app: Client;
let fixture: Parcel[];
let admin: string;

const PLAIN = "DL-SEL-001";
const LINKED = "DL-SEL-017";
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

const original = (id: string): Parcel => fixture.find((p) => p.id === id)!;
const form = (id: string, changes: Partial<FactsEditInput> = {}, version = 0): FactsEditInput => ({
  ...factsToForm(original(id)),
  version,
  ...changes,
});

async function stored(id: string): Promise<string | null> {
  const { rows } = await owner.query<{ ref: string | null }>("SELECT land_record_ref AS ref FROM parcels WHERE id = $1", [id]);
  return rows[0]!.ref;
}

async function entries(id: string) {
  const { rows } = await owner.query<{ id: string; event: string; summary: string }>(
    "SELECT id::text AS id, event, summary FROM change_log WHERE entity_id = $1 ORDER BY id",
    [id],
  );
  return rows;
}

describe("the seed", () => {
  it("stores the seeded references, and reads them back as in data/parcels.json", async () => {
    expect(await stored(LINKED)).toBe("MOCK-SEL-40217");
    expect(await stored(PLAIN)).toBeNull();
    expect(await getParcel(LINKED)).toEqual(original(LINKED));
    expect(Object.hasOwn((await getParcel(PLAIN))!, "landRecordRef")).toBe(false);
  });
});

describe("saving the reference as a fact", () => {
  it("sets one, adding 1 to the version and logging it", async () => {
    const result = await saveParcelFacts(PLAIN, form(PLAIN, { landRecordRef: "mock-sel-00001" }), admin);
    expect(result).toMatchObject({ ok: true, version: 1 });
    expect(await stored(PLAIN)).toBe("MOCK-SEL-00001");
    expect(await getParcel(PLAIN)).toEqual({ ...original(PLAIN), landRecordRef: "MOCK-SEL-00001" });
    expect(await entries(PLAIN)).toMatchObject([{ event: "update", summary: "Land record reference: None → MOCK-SEL-00001" }]);
  });

  it("changes and clears one; undo and revert put it back", async () => {
    expect(await saveParcelFacts(LINKED, form(LINKED, { landRecordRef: "MOCK-SEL-40299" }), admin)).toMatchObject({ ok: true });
    expect(await stored(LINKED)).toBe("MOCK-SEL-40299");
    const cleared = await saveParcelFacts(LINKED, form(LINKED, { landRecordRef: "" }, 1), admin);
    expect(cleared, JSON.stringify(cleared)).toMatchObject({ ok: true });
    expect(await stored(LINKED)).toBeNull();
    expect(Object.hasOwn((await getParcel(LINKED))!, "landRecordRef")).toBe(false);

    const log = await entries(LINKED);
    expect(log.map((e) => e.summary)).toEqual([
      "Land record reference: MOCK-SEL-40217 → MOCK-SEL-40299",
      "Land record reference: MOCK-SEL-40299 → None",
    ]);
    expect(await undoLatestChange(LINKED, log[1]!.id, admin)).toMatchObject({ ok: true });
    expect(await stored(LINKED)).toBe("MOCK-SEL-40299");
    expect(await revertToOriginal(LINKED, 3, admin)).toMatchObject({ ok: true });
    expect(await getParcel(LINKED)).toEqual(original(LINKED));
  });

  it("refuses another state's code and writes nothing", async () => {
    const result = await saveParcelFacts(PLAIN, form(PLAIN, { landRecordRef: "MOCK-PRK-00001" }), admin);
    expect(result).toMatchObject({ ok: false, reason: "invalid", errors: { landRecordRef: expect.stringMatching(/MOCK-SEL-/) } });
    expect(await stored(PLAIN)).toBeNull();
    expect(await entries(PLAIN)).toEqual([]);
  });

  it("adds a parcel with a reference", async () => {
    const result = await createParcel(
      { ...emptyNewParcelForm(), state: "Perak", district: "Ipoh", ministry: "KKR", areaHa: "2", utilisation: "idle", landRecordRef: "MOCK-PRK-00042" },
      admin,
    );
    if (!result.ok) throw new Error(`add failed: ${JSON.stringify(result)}`);
    expect(await stored(result.id)).toBe("MOCK-PRK-00042");
    expect((await getParcel(result.id))!.landRecordRef).toBe("MOCK-PRK-00042");
  });
});

describe("the database", () => {
  it.each(["MOCK-SEL-1", "mock-sel-00001", "REAL-SEL-00001", "MOCK-SEL-00001 ", ""])("refuses the form %j", async (ref) => {
    await expect(owner.query("UPDATE parcels SET land_record_ref = $1 WHERE id = $2", [ref, PLAIN])).rejects.toThrow(
      /parcels_land_record_ref_form/,
    );
  });

  it("refuses a reference on an estimated lot", async () => {
    await expect(owner.query("UPDATE parcels SET land_record_ref = 'MOCK-WPK-00001' WHERE id = $1", [ESTIMATED])).rejects.toThrow(
      /parcels_land_record_ref_not_estimated/,
    );
  });

  it("lets the app role update and insert the column, and still not change a parcel's state or estimate marker", async () => {
    await app.query("UPDATE parcels SET land_record_ref = 'MOCK-SEL-00003' WHERE id = $1", [PLAIN]);
    expect(await stored(PLAIN)).toBe("MOCK-SEL-00003");
    await app.query(
      `INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation, land_record_ref)
       VALUES ('DL-PRK-900', 'Perak', 'Ipoh', 'KKR', 1, 'idle', 'MOCK-PRK-00900')`,
    );
    expect(await stored("DL-PRK-900")).toBe("MOCK-PRK-00900");
    await expect(app.query("UPDATE parcels SET state = 'Perak' WHERE id = $1", [PLAIN])).rejects.toThrow(/permission denied/);
    await expect(app.query("UPDATE parcels SET estimate_of = NULL WHERE id = $1", [ESTIMATED])).rejects.toThrow(/permission denied/);
  });
});
