import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetActionRows, updateActionRow } from "../../lib/db/actions";
import { closePool } from "../../lib/db/client";
import { getFigureRows, saveFigure, saveSiteText } from "../../lib/db/content-edits";
import { archiveParcel, saveParcelFacts } from "../../lib/db/parcel-edits";
import { getChangeEditors, getRecentChanges } from "../../lib/db/recent-changes";
import { factsToForm, type FactsEditInput } from "../../lib/parcel-edit";
import { ACTION_RESET_SUMMARY, BY_NONE, NO_FILTERS, type ChangesFilters, type RecentChange } from "../../lib/recent-changes";
import type { Parcel } from "../../lib/types";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 41: reading the Recent changes page (ARCHITECTURE.md §10.7). Runs
// as a login in `dland_app`, the app role, so it also shows the page needs no
// new grant: the role already reads change_log, action_history and users.

let db: TestDatabase;
let owner: Client;
let fixture: Parcel[];
let admin: string;
let ben: string;

const ID = "DL-SEL-001";
const BANNER = "The idle-land figures, edited, are for learning purposes only.";
/** The Kuala Lumpur figure's KPM row: 4 estimated lots. */
const KPM_LOTS = ["DL-WPK-043", "DL-WPK-044", "DL-WPK-045", "DL-WPK-046"];

async function addUser(email: string, name: string, role: "admin" | "user" = "user"): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, role, status, activated_at)
     VALUES ($1, $2, 'scrypt$test', $3, 'active', now()) RETURNING id`,
    [email, name, role],
  );
  return rows[0]!.id;
}

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  fixture = (await readFixture()) as Parcel[];
  await seed(owner, fixture);
  process.env.DATABASE_URL = await db.createAppLogin();
  admin = await addUser("admin@example.test", "Aisha Rahman", "admin");
  ben = await addUser("ben@example.test", "Ben Tan");
});

afterAll(async () => {
  await closePool();
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  // Clears change_log and the parcels' edits; the tracker's log by hand.
  await seed(owner, fixture, { discardEdits: true });
  await owner.query("TRUNCATE action_rows, action_history");
  await owner.query("DELETE FROM users WHERE id <> ALL($1::uuid[])", [[admin, ben]]);
});

function facts(changes: Partial<FactsEditInput>, id = ID): FactsEditInput {
  return { ...factsToForm(fixture.find((p) => p.id === id)!), version: 0, ...changes };
}

function trackerEdit(overrides: Record<string, unknown> = {}) {
  return {
    parcelId: ID,
    responsibleAgency: "Ministry of Education (KPM)",
    nextAction: "Confirm the current use with the district office",
    approvalStatus: "in_consultation",
    dueDate: "2027-03-31",
    reviewTrigger: "Site visit completed",
    version: 0,
    ...overrides,
  };
}

/** One of each kind of change, each in its own transaction, in this order. */
async function oneOfEach() {
  expect((await saveParcelFacts(ID, facts({ district: "Klang" }), admin)).ok).toBe(true);
  const kl = (await getFigureRows()).kl_idle_figure;
  const form = { rows: kl.map((r) => ({ key: r.key, lots: r.lots, area: r.key === "KPM" ? "100000" : String(r.area) })) };
  expect((await saveFigure("kl_idle_figure", form, 0, admin)).ok).toBe(true);
  expect((await saveSiteText("banner.learning", BANNER, 0, ben)).ok).toBe(true);
  expect((await updateActionRow(trackerEdit(), ben)).ok).toBe(true);
  await resetActionRows(admin);
}

const filters = (over: Partial<ChangesFilters>): ChangesFilters => ({ ...NO_FILTERS, ...over });
const kinds = (entries: readonly RecentChange[]) => entries.map((e) => `${e.kind}:${e.event}:${e.entityId}`);

describe("getRecentChanges: every change, once, newest first", () => {
  it("lists each kind of change with its editor, and folds a figure's lot entries under it", async () => {
    await oneOfEach();
    const { entries, total } = await getRecentChanges(NO_FILTERS);
    expect(total).toBe(5);
    expect(kinds(entries)).toEqual([
      "action:reset:null",
      `action:update:${ID}`,
      "site_text:update:banner.learning",
      "figure:update:kl_idle_figure",
      `parcel:update:${ID}`,
    ]);
    expect(entries.map((e) => e.changedBy)).toEqual(["Aisha Rahman", "Ben Tan", "Ben Tan", "Aisha Rahman", "Aisha Rahman"]);
    expect(entries[0]!.summary).toBe(ACTION_RESET_SUMMARY);
    expect(entries[1]!.summary).toBe("First edit saved: Status: In consultation; Due date: 31 Mar 2027");
    expect(entries[4]!.summary).toContain("District");
    expect(entries[4]!.parcelStatus).toBe("active");

    const figure = entries[3]!;
    expect(figure.lots.map((l) => l.entityId).sort()).toEqual(KPM_LOTS);
    expect(figure.lots.every((l) => l.kind === "parcel" && l.estimatedLot && l.changedAtExact === figure.changedAtExact)).toBe(true);
  });

  it("lists the lot entries on their own under the Parcels filter, and under the figure with the Figures filter", async () => {
    await oneOfEach();
    const parcels = await getRecentChanges(filters({ kind: "parcel" }));
    expect(parcels.total).toBe(5);
    expect(parcels.entries.map((e) => e.entityId).sort()).toEqual([ID, ...KPM_LOTS].sort());
    expect(parcels.entries.every((e) => e.lots.length === 0)).toBe(true);

    const figures = await getRecentChanges(filters({ kind: "figure" }));
    expect(figures.total).toBe(1);
    expect(figures.entries[0]!.lots).toHaveLength(4);
  });

  it("returns only matching entries for each filter and for filters combined, with the right total", async () => {
    await oneOfEach();
    const check = async (f: Partial<ChangesFilters>, expected: string[]) => {
      const { entries, total } = await getRecentChanges(filters(f));
      expect(kinds(entries), JSON.stringify(f)).toEqual(expected);
      expect(total).toBe(expected.length);
    };
    await check({ kind: "action" }, ["action:reset:null", `action:update:${ID}`]);
    await check({ kind: "site_text" }, ["site_text:update:banner.learning"]);
    await check({ by: ben }, [`action:update:${ID}`, "site_text:update:banner.learning"]);
    await check({ by: admin }, ["action:reset:null", "figure:update:kl_idle_figure", `parcel:update:${ID}`]);
    await check({ by: admin, kind: "action" }, ["action:reset:null"]);
    await check({ by: BY_NONE }, []);
    await check({ by: "00000000-0000-4000-8000-000000000000" }, []);
  });

  it("uses Malaysian days for the dates: 23:30 on 8 Dec in Malaysia is on the 8th, 00:30 on the 9th", async () => {
    await owner.query(
      `INSERT INTO change_log (entity, entity_id, event, before, after, summary, changed_by, changed_at)
       VALUES ('site_text', 'banner.learning', 'update', '{"value":"a"}', '{"value":"b"}', 'Late on the 8th', $1, '2026-12-08T15:30:00Z')`,
      [admin],
    );
    await owner.query(`INSERT INTO action_history (event, changed_by, changed_at) VALUES ('reset', $1, '2026-12-08T16:30:00Z')`, [admin]);
    const summaries = async (f: Partial<ChangesFilters>) => (await getRecentChanges(filters(f))).entries.map((e) => e.summary);
    expect(await summaries({ to: "2026-12-08" })).toEqual(["Late on the 8th"]);
    expect(await summaries({ from: "2026-12-08", to: "2026-12-08" })).toEqual(["Late on the 8th"]);
    expect(await summaries({ from: "2026-12-09" })).toEqual([ACTION_RESET_SUMMARY]);
    expect(await summaries({ from: "2026-12-09", to: "2026-12-09" })).toEqual([ACTION_RESET_SUMMARY]);
    expect(await summaries({ to: "2026-12-07" })).toEqual([]);
  });
});

describe("getRecentChanges: pages", () => {
  it("starts page 2 where page 1 ended, with nothing repeated or skipped when entries share a time", async () => {
    // 60 entries in each log, all at the same moment.
    await owner.query(
      `INSERT INTO change_log (entity, entity_id, event, before, after, summary, changed_by, changed_at)
       SELECT 'site_text', 'method.sources', 'update', '{"value":"a"}', '{"value":"b"}', 'Same moment ' || n, $1, '2026-12-08T02:00:00Z'
         FROM generate_series(1, 60) AS n`,
      [admin],
    );
    await owner.query(
      `INSERT INTO action_history (event, changed_by, changed_at) SELECT 'reset', $1, '2026-12-08T02:00:00Z' FROM generate_series(1, 60)`,
      [ben],
    );
    const pages = await Promise.all([1, 2, 3].map((page) => getRecentChanges(filters({ page }))));
    expect(pages.map((p) => p.total)).toEqual([120, 120, 120]);
    expect(pages.map((p) => p.entries.length)).toEqual([50, 50, 20]);
    const keys = pages.flatMap((p) => p.entries.map((e) => e.key));
    expect(new Set(keys).size).toBe(120);
    // change_log first within the moment, each log newest (highest ID) first.
    expect(keys.slice(0, 60).every((k) => k.startsWith("c"))).toBe(true);
    const ids = keys.slice(0, 60).map((k) => Number(k.slice(1)));
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect((await getRecentChanges(filters({ page: 4 }))).entries).toEqual([]);
  });
});

describe("getRecentChanges: editors and parcels that are gone", () => {
  it("shows no name for a deleted account's entry, which matches by=none", async () => {
    const gone = await addUser("gone@example.test", "Gone Person", "admin");
    expect((await saveSiteText("method.limits", "One point about limits.", 0, gone)).ok).toBe(true);
    await owner.query("DELETE FROM users WHERE id = $1", [gone]);
    const { entries } = await getRecentChanges(filters({ by: BY_NONE }));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "site_text", changedBy: null, changedById: null });
    expect((await getChangeEditors()).unrecorded).toBe(true);
  });

  it("still lists an archived parcel's and a removed parcel's entries, with their status for the link", async () => {
    expect((await saveParcelFacts(ID, facts({ district: "Klang" }), admin)).ok).toBe(true);
    expect((await archiveParcel(ID, 1, admin)).ok).toBe(true);
    // A parcel that is no longer in the parcels table.
    await owner.query(
      `INSERT INTO change_log (entity, entity_id, event, before, after, summary, changed_by)
       VALUES ('parcel', 'DL-SEL-999', 'create', NULL, '{"id":"DL-SEL-999"}', 'Added parcel DL-SEL-999', $1)`,
      [admin],
    );
    const { entries } = await getRecentChanges(filters({ kind: "parcel" }));
    expect(entries.map((e) => [e.entityId, e.event, e.parcelStatus])).toEqual([
      ["DL-SEL-999", "create", "missing"],
      [ID, "archive", "archived"],
      [ID, "update", "archived"],
    ]);
  });
});

describe("getChangeEditors", () => {
  it("lists the people in either log by name, with emails only to tell the same name apart", async () => {
    expect(await getChangeEditors()).toEqual({ editors: [], unrecorded: false });
    await oneOfEach();
    expect(await getChangeEditors()).toEqual({
      editors: [
        { id: admin, label: "Aisha Rahman" },
        { id: ben, label: "Ben Tan" },
      ],
      unrecorded: false,
    });
    const twin = await addUser("ben.two@example.test", "Ben Tan");
    expect((await saveSiteText("method.sources", "One point about sources.", 0, twin)).ok).toBe(true);
    expect((await getChangeEditors()).editors.map((e) => e.label)).toEqual([
      "Aisha Rahman",
      "Ben Tan (ben.two@example.test)",
      "Ben Tan (ben@example.test)",
    ]);
  });
});
