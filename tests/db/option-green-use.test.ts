import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import { revertToOriginal, saveParcelFacts, saveParcelOptions, undoLatestChange } from "../../lib/db/parcel-edits";
import { getParcel, getParcels } from "../../lib/db/parcels";
import { factsToForm, optionsToForm, type OptionForm } from "../../lib/parcel-edit";
import { GREEN_USES, type Parcel } from "../../lib/types";
import { loadMigrations, migrate } from "../../scripts/lib/migrations";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createEmptyDatabase, createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 47 (ARCHITECTURE.md §9.2, §10.11, D33): one green or interim use label
// per option. Saves run as a login in `dland_app`: the column falls under
// 0008's grant on `options`, so 0017 adds none.

let db: TestDatabase;
let owner: Client;
let fixture: Parcel[];
let admin: string;

const PLAIN = "DL-SEL-001";
const PLAIN_OPTION = "DL-SEL-001-retain";
const LABELLED = "DL-SWK-020";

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

/** Saves the parcel as stored, with its first option changed. */
async function save(id: string, change: Partial<OptionForm>, version: number) {
  const form = optionsToForm(structuredClone((await getParcel(id))!));
  Object.assign(form.options[0]!, change);
  return saveParcelOptions(id, { ...form, version }, admin);
}
const label = async (id: string) => (await getParcel(id))!.options[0]!.greenUse;

async function history(id: string) {
  const { rows } = await owner.query<{ id: string; summary: string }>(
    "SELECT id::text AS id, summary FROM change_log WHERE entity_id = $1 ORDER BY change_log.id DESC",
    [id],
  );
  return rows;
}

describe("the migration and the seed", () => {
  it("leaves an option that was already there without a label", async () => {
    const all = await loadMigrations();
    const at = all.findIndex((m) => m.file === "0017_option_green_use.sql");
    expect(at).toBeGreaterThan(0);
    const old = await createEmptyDatabase();
    const client = await old.connect();
    try {
      await migrate(client, all.slice(0, at));
      await client.query("INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation) VALUES ('P1', 's', 'd', 'm', 1, 'idle')");
      await client.query(
        `INSERT INTO options (parcel_id, id, sort_order, pathway, funding_status, risks, non_monetised_impacts, consulted_agencies, required_approvals, next_action)
         VALUES ('P1', 'O1', 0, 'consider_disposal', 'unconfirmed', '{}', '{}', '{}', '{}', 'x')`,
      );
      await migrate(client, all.slice(0, at + 1));
      expect((await client.query("SELECT id, green_use FROM options")).rows).toEqual([{ id: "O1", green_use: null }]);
    } finally {
      await client.end();
      await old.drop();
    }
  });

  it("round-trips every parcel, with the label absent where there is none", async () => {
    expect(await getParcels()).toEqual([...fixture].sort((a, b) => (a.id < b.id ? -1 : 1)));
  });
});

describe("saveParcelOptions", () => {
  it("sets, changes and clears the label, with one history entry each", async () => {
    expect(await save(PLAIN, { greenUse: "habitat" }, 0)).toMatchObject({ ok: true, version: 1 });
    const labelled = original(PLAIN);
    labelled.options[0]!.greenUse = "habitat";
    expect(await getParcel(PLAIN)).toEqual(labelled);

    expect(await save(PLAIN, { greenUse: "temporary_community" }, 1)).toMatchObject({ ok: true, version: 2 });
    expect(await label(PLAIN)).toBe("temporary_community");

    expect(await save(PLAIN, { greenUse: "" }, 2)).toMatchObject({ ok: true, version: 3 });
    expect(await getParcel(PLAIN)).toEqual(original(PLAIN));

    expect((await history(PLAIN)).map((h) => h.summary)).toEqual([
      `Option ${PLAIN_OPTION}: Green or interim use: Temporary community use → None`,
      `Option ${PLAIN_OPTION}: Green or interim use: Habitat → Temporary community use`,
      `Option ${PLAIN_OPTION}: Green or interim use: None → Habitat`,
    ]);
  });

  it("refuses a label on disposal and a temporary use without a review date, and writes nothing", async () => {
    expect(await save(PLAIN, { greenUse: "habitat", pathway: "consider_disposal" }, 0)).toMatchObject({
      ok: false,
      reason: "invalid",
      errors: { "options.0.greenUse": expect.stringContaining("cannot carry") },
    });
    expect(await save(PLAIN, { greenUse: "temporary_community", reviewDate: "" }, 0)).toMatchObject({
      ok: false,
      reason: "invalid",
      errors: { "options.0.reviewDate": expect.stringContaining("Enter a review date") },
    });
    expect(await getParcel(PLAIN)).toEqual(original(PLAIN));
    expect(await history(PLAIN)).toEqual([]);
  });
});

describe("undo, revert and other changes", () => {
  it("undo and revert restore the label exactly", async () => {
    expect(await save(PLAIN, { greenUse: "green_space" }, 0)).toMatchObject({ ok: true });
    expect(await undoLatestChange(PLAIN, (await history(PLAIN))[0]!.id, admin)).toMatchObject({ ok: true, version: 2 });
    expect(await getParcel(PLAIN)).toEqual(original(PLAIN));

    // The seeded label comes back both ways.
    const form = optionsToForm(original(LABELLED));
    for (const o of form.options) o.greenUse = "";
    expect(await saveParcelOptions(LABELLED, { ...form, version: 0 }, admin)).toMatchObject({ ok: true });
    expect((await getParcel(LABELLED))!.options.some((o) => o.greenUse !== undefined)).toBe(false);
    expect(await undoLatestChange(LABELLED, (await history(LABELLED))[0]!.id, admin)).toMatchObject({ ok: true, version: 2 });
    expect(await getParcel(LABELLED)).toEqual(original(LABELLED));
    expect(await saveParcelOptions(LABELLED, { ...form, version: 2 }, admin)).toMatchObject({ ok: true });
    expect(await revertToOriginal(LABELLED, 3, admin)).toMatchObject({ ok: true });
    expect(await getParcel(LABELLED)).toEqual(original(LABELLED));
  });

  it("a facts save leaves the label unchanged", async () => {
    const facts = { ...factsToForm(original(LABELLED)), titleStatus: "Synthetic title, checked", version: 0 };
    expect(await saveParcelFacts(LABELLED, facts, admin)).toMatchObject({ ok: true });
    expect((await getParcel(LABELLED))!.options).toEqual(original(LABELLED).options);
  });
});

describe("the database", () => {
  const set = (use: string | null, pathway: string, date: string | null) =>
    owner.query("UPDATE options SET green_use = $1, pathway = $2, review_date = $3 WHERE parcel_id = $4 AND id = $5", [
      use,
      pathway,
      date,
      PLAIN,
      PLAIN_OPTION,
    ]);

  it.each([
    ["an unknown label", "solar", "retain", "2027-01-01", "options_green_use_known"],
    ["a label on a disposal option", "habitat", "consider_disposal", "2027-01-01", "options_green_use_not_disposal"],
    ["a temporary community use without a review date", "temporary_community", "retain", null, "options_temporary_use_review_date"],
  ])("refuses %s", async (_name, use, pathway, date, constraint) => {
    await expect(set(use, pathway, date)).rejects.toMatchObject({ constraint });
  });

  it("accepts every label with a review date, the four green uses without one, and no label anywhere", async () => {
    for (const use of GREEN_USES) await set(use, "lease_shared", "2027-01-01");
    for (const use of GREEN_USES.filter((u) => u !== "temporary_community")) await set(use, "repurpose", null);
    await set(null, "consider_disposal", null);
  });
});
