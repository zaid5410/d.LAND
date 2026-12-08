import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../lib/db/client";
import {
  CONTENT_CONFLICT_MESSAGE,
  CONTENT_UNDO_NOT_LATEST_MESSAGE,
  getContentForEdit,
  getContentList,
  getFigureRows,
  getSiteText,
  saveFigure,
  saveSiteText,
  TEXT_NOTHING_CHANGED,
  undoFigure,
  undoSiteText,
} from "../../lib/db/content-edits";
import { getParcelForEdit, revertToOriginal, undoLatestChange } from "../../lib/db/parcel-edits";
import { getParcel } from "../../lib/db/parcels";
import { SITE_TEXT } from "../../lib/config/site-text";
import { areaField, LOTS_FIXED_MESSAGE, seedFigureRows, type FigureRow } from "../../lib/figures";
import type { Parcel } from "../../lib/types";
import { readFixture, seed, SeedEditsError } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 40: editing the learning figures and the site's wording
// (ARCHITECTURE.md §9.2, §9.3, §10.8, D28). Runs as a login in `dland_app`,
// the app role, so the grants in 0010_content_edits.sql are tested too.

let db: TestDatabase;
let owner: Client;
let fixture: Parcel[];
let admin: string;

const BANNER = "The idle-land figures, edited, are for learning purposes only.";
/** The Kuala Lumpur figure's KPM row: 4 lots, 90,194 m². */
const KPM_LOTS = ["DL-WPK-043", "DL-WPK-044", "DL-WPK-045", "DL-WPK-046"];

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

async function entries(entity: string, entityId?: string) {
  const { rows } = await owner.query(
    `SELECT entity, entity_id, event, before, after, summary, undoes::text AS undoes, changed_by
       FROM change_log WHERE entity = $1 AND ($2::text IS NULL OR entity_id = $2) ORDER BY id`,
    [entity, entityId ?? null],
  );
  return rows;
}

/** The figure form as the page sends it, with some areas changed. */
function figureForm(rows: readonly FigureRow[], change: Record<string, string>) {
  return { rows: rows.map((r) => ({ key: r.key, lots: r.lots, area: change[r.key] ?? String(r.area) })) };
}

async function lotAreas(ids: readonly string[]): Promise<number[]> {
  const { rows } = await owner.query<{ area: number }>(
    `SELECT area_ha::float8 AS area FROM parcels WHERE id = ANY($1) ORDER BY id COLLATE "C"`,
    [ids],
  );
  return rows.map((r) => r.area);
}

const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0);

describe("the seed (ticket 40)", () => {
  it("writes the figure rows equal to the code constants, and shows every text's default", async () => {
    const rows = await getFigureRows();
    expect(rows.kl_idle_figure).toEqual([...seedFigureRows("kl_idle_figure")].sort((a, b) => (a.key < b.key ? -1 : 1)));
    expect(rows.ptp_idle_figure).toEqual([...seedFigureRows("ptp_idle_figure")].sort((a, b) => (a.key < b.key ? -1 : 1)));
    const text = await getSiteText();
    for (const [key, rule] of Object.entries(SITE_TEXT)) expect(text[key as keyof typeof text]).toBe(rule.defaultValue);
  });

  it("refuses after a content edit without --discard-edits, and with it clears the text and restores the figures", async () => {
    expect((await saveSiteText("banner.learning", BANNER, 0, admin)).ok).toBe(true);
    const rows = (await getFigureRows()).kl_idle_figure;
    expect((await saveFigure("kl_idle_figure", figureForm(rows, { KPM: "100000" }), 0, admin)).ok).toBe(true);

    await expect(seed(owner, fixture)).rejects.toBeInstanceOf(SeedEditsError);
    expect((await getSiteText())["banner.learning"]).toBe(BANNER);

    await seed(owner, fixture, { discardEdits: true });
    expect((await getSiteText())["banner.learning"]).toBe(SITE_TEXT["banner.learning"].defaultValue);
    expect((await getFigureRows()).kl_idle_figure.find((r) => r.key === "KPM")!.area).toBe(90_194);
    expect(await lotAreas(KPM_LOTS)).toEqual(fixture.filter((p) => KPM_LOTS.includes(p.id)).map((p) => p.areaHa));
  });
});

describe("saveSiteText", () => {
  it("saves a text that passes the checks, with one entry, and the pages read it", async () => {
    const result = await saveSiteText("banner.learning", `  ${BANNER} `, 0, admin);
    expect(result).toMatchObject({ ok: true, version: 1 });
    expect((await getSiteText())["banner.learning"]).toBe(BANNER);
    const log = await entries("site_text", "banner.learning");
    expect(log).toEqual([
      expect.objectContaining({
        event: "update",
        before: { value: SITE_TEXT["banner.learning"].defaultValue },
        after: { value: BANNER },
        changed_by: admin,
      }),
    ]);
    const edit = await getContentForEdit("banner.learning");
    expect(edit).toMatchObject({ text: BANNER, version: 1, updatedBy: "Aisha Rahman" });
    expect(edit!.history).toHaveLength(1);
  });

  it("refuses a failed wording check, an unchanged text and an unknown key, writing nothing", async () => {
    expect(await saveSiteText("banner.learning", "These savings are for learning only.", 0, admin)).toMatchObject({
      ok: false,
      reason: "invalid",
      errors: { text: expect.stringMatching(/Remove “savings”/) },
    });
    expect(await saveSiteText("banner.learning", "Edited figures.", 0, admin)).toMatchObject({
      reason: "invalid",
      errors: { text: expect.stringMatching(/for learning only/) },
    });
    expect(await saveSiteText("banner.learning", SITE_TEXT["banner.learning"].defaultValue, 0, admin)).toMatchObject({
      reason: "invalid",
      errors: { text: TEXT_NOTHING_CHANGED },
    });
    expect(await saveSiteText("scoring.weights", BANNER, 0, admin)).toEqual({ ok: false, reason: "not_found" });
    expect((await owner.query("SELECT count(*)::int AS n FROM site_text")).rows[0].n).toBe(0);
    expect(await entries("site_text")).toEqual([]);
  });

  it("refuses a stale version", async () => {
    expect((await saveSiteText("method.limits", "One limit.", 0, admin)).ok).toBe(true);
    expect(await saveSiteText("method.limits", "Another limit.", 0, admin)).toEqual({
      ok: false,
      reason: "conflict",
      message: CONTENT_CONFLICT_MESSAGE,
    });
    expect((await getSiteText())["method.limits"]).toBe("One limit.");
  });

  it("is undone by its latest entry only, and the undo is itself logged and can be undone", async () => {
    await saveSiteText("method.sources", "First.", 0, admin);
    await saveSiteText("method.sources", "Second.", 1, admin);
    const [first, second] = await entries("site_text", "method.sources");
    const { rows: ids } = await owner.query(`SELECT id::text FROM change_log WHERE entity_id = 'method.sources' ORDER BY change_log.id`);
    expect(await undoSiteText("method.sources", ids[0].id, admin)).toMatchObject({ reason: "conflict", message: CONTENT_UNDO_NOT_LATEST_MESSAGE });
    expect(first.after).toEqual({ value: "First." });
    expect(second.after).toEqual({ value: "Second." });

    expect(await undoSiteText("method.sources", ids[1].id, admin)).toMatchObject({ ok: true, version: 3 });
    expect((await getSiteText())["method.sources"]).toBe("First.");
    const log = await entries("site_text", "method.sources");
    expect(log[2]).toMatchObject({ event: "undo", undoes: ids[1].id, before: { value: "Second." }, after: { value: "First." } });

    const { rows: latest } = await owner.query(`SELECT id::text FROM change_log WHERE entity_id = 'method.sources' ORDER BY change_log.id DESC LIMIT 1`);
    expect((await undoSiteText("method.sources", latest[0].id, admin)).ok).toBe(true);
    expect((await getSiteText())["method.sources"]).toBe("Second.");
  });

  it("undoes a first change back to the default", async () => {
    await saveSiteText("figure.kl.note", "For learning only. Edited.", 0, admin);
    const [entry] = await owner.query(`SELECT id::text FROM change_log WHERE entity_id = 'figure.kl.note'`).then((r) => r.rows);
    expect((await undoSiteText("figure.kl.note", entry.id, admin)).ok).toBe(true);
    expect((await getSiteText())["figure.kl.note"]).toBe(SITE_TEXT["figure.kl.note"].defaultValue);
  });
});

describe("saveFigure", () => {
  it("changes a Kuala Lumpur row's area and re-shares it among that ministry's lots, an archived one included", async () => {
    await owner.query(`UPDATE parcels SET archived_at = now() WHERE id = 'DL-WPK-046'`);
    const rows = (await getFigureRows()).kl_idle_figure;
    const result = await saveFigure("kl_idle_figure", figureForm(rows, { KPM: "100,000.01" }), 0, admin);
    expect(result).toMatchObject({ ok: true, version: 1 });

    expect((await getFigureRows()).kl_idle_figure.find((r) => r.key === "KPM")).toEqual({ key: "KPM", lots: 4, area: 100_000.01 });
    const areas = await lotAreas(KPM_LOTS);
    expect(areas).toEqual([2.5, 2.5, 2.5, 2.500001]);
    expect(Math.abs(sum(areas) - 10.000001)).toBeLessThan(0.000001);
    // The archived lot is re-shared too, and stays archived.
    expect((await owner.query(`SELECT archived_at IS NOT NULL AS a FROM parcels WHERE id = 'DL-WPK-046'`)).rows[0].a).toBe(true);
    // The other rows' lots are untouched.
    expect((await getParcel("DL-WPK-041"))!.areaHa).toBe(14.571921);

    const lotLog = await entries("parcel");
    expect(lotLog.map((e) => e.entity_id)).toEqual(KPM_LOTS);
    for (const e of lotLog) {
      expect(e).toMatchObject({ event: "update", changed_by: admin });
      expect(e.before.areaHa).toBe(2.25485);
      expect(e.summary).toMatch(/re-shared from the Kuala Lumpur idle-land figure \(KPM row changed\)/);
    }
    const figureLog = await entries("figure", "kl_idle_figure");
    expect(figureLog).toHaveLength(1);
    expect(figureLog[0]).toMatchObject({ event: "update", summary: "Area KPM: 90,194 → 100,000.01 m²" });
    expect(figureLog[0].before).toEqual(rows);
  });

  it("re-shares a PTP state's area among that state's lots", async () => {
    const rows = (await getFigureRows()).ptp_idle_figure;
    expect((await saveFigure("ptp_idle_figure", figureForm(rows, { Kelantan: "1" }), 0, admin)).ok).toBe(true);
    const ids = fixture.filter((p) => p.estimateOf === "ptp_idle_figure" && p.state === "Kelantan").map((p) => p.id);
    expect(await lotAreas(ids)).toEqual([0.5, 0.5]);
  });

  it("refuses a changed lot count, a bad area and a stale version, writing nothing", async () => {
    const rows = (await getFigureRows()).kl_idle_figure;
    const sent = figureForm(rows, { KPM: "100000" });
    sent.rows = sent.rows.map((r) => (r.key === "KPM" ? { ...r, lots: 5 } : r));
    expect(await saveFigure("kl_idle_figure", sent, 0, admin)).toEqual({
      ok: false,
      reason: "invalid",
      errors: { [areaField("KPM")]: LOTS_FIXED_MESSAGE },
    });
    expect(await saveFigure("kl_idle_figure", figureForm(rows, { KPM: "0" }), 0, admin)).toMatchObject({ reason: "invalid" });
    expect(await saveFigure("kl_idle_figure", figureForm(rows, { KPM: "100000" }), 3, admin)).toMatchObject({ reason: "conflict" });
    expect(await saveFigure("other", figureForm(rows, {}), 0, admin)).toEqual({ ok: false, reason: "not_found" });
    expect((await getFigureRows()).kl_idle_figure).toEqual(rows);
    expect(await owner.query("SELECT count(*)::int AS n FROM change_log").then((r) => r.rows[0].n)).toBe(0);
  });

  it("refuses, writing nothing, when a row's lots no longer match its lot count", async () => {
    // A lot moved to another ministry by hand (owner role): KPM has 3 lots, but the row says 4.
    await owner.query(`UPDATE parcels SET ministry = 'JPM' WHERE id = 'DL-WPK-046'`);
    const rows = (await getFigureRows()).kl_idle_figure;
    expect(await saveFigure("kl_idle_figure", figureForm(rows, { KPM: "100000" }), 0, admin)).toMatchObject({
      ok: false,
      reason: "refused",
    });
    expect((await getFigureRows()).kl_idle_figure).toEqual(rows);
    expect(await owner.query("SELECT count(*)::int AS n FROM change_log").then((r) => r.rows[0].n)).toBe(0);
  });

  it("is undone on the figure, which restores the earlier areas and re-shares the lots again", async () => {
    const rows = (await getFigureRows()).kl_idle_figure;
    await saveFigure("kl_idle_figure", figureForm(rows, { KPM: "100000", JPM: "50000" }), 0, admin);
    const [figureEntry] = await entries("figure", "kl_idle_figure");
    const { rows: ids } = await owner.query(`SELECT id::text FROM change_log WHERE entity = 'figure'`);
    expect(figureEntry.summary).toBe("Area JPM: 42,209 → 50,000 m²; KPM: 90,194 → 100,000 m²");

    expect(await undoFigure("kl_idle_figure", ids[0].id, admin)).toMatchObject({ ok: true, version: 4 });
    expect((await getFigureRows()).kl_idle_figure).toEqual(rows);
    expect(await lotAreas(KPM_LOTS)).toEqual([2.25485, 2.25485, 2.25485, 2.25485]);
    const figureLog = await entries("figure", "kl_idle_figure");
    expect(figureLog[1]).toMatchObject({ event: "undo", undoes: ids[0].id });
    // Each lot changed twice: once by the save, once by the undo.
    expect((await entries("parcel")).length).toBe(2 * (KPM_LOTS.length + 2));
    expect(await undoFigure("kl_idle_figure", ids[0].id, admin)).toMatchObject({ reason: "conflict" });
  });

  it("leaves a lot's re-shared area alone on the parcel page: no Undo there, and Revert keeps it", async () => {
    const rows = (await getFigureRows()).kl_idle_figure;
    await saveFigure("kl_idle_figure", figureForm(rows, { KPM: "100000" }), 0, admin);
    const lot = await getParcelForEdit("DL-WPK-043");
    expect(lot!.history[0]).toMatchObject({ areaChanged: true });
    const undo = await undoLatestChange("DL-WPK-043", lot!.history[0]!.id, admin);
    expect(undo).toMatchObject({ ok: false, reason: "refused" });
    // Nothing else to revert: the lot matches its original apart from the area its figure sets.
    expect(await revertToOriginal("DL-WPK-043", lot!.version, admin)).toMatchObject({ ok: false, reason: "refused" });
    expect((await getParcel("DL-WPK-043"))!.areaHa).toBe(2.5);
  });
});

describe("the content list", () => {
  it("gives each text and figure its version and last change", async () => {
    await saveSiteText("banner.learning", BANNER, 0, admin);
    const list = await getContentList();
    expect(list["banner.learning"]).toMatchObject({ version: 1, updatedBy: "Aisha Rahman" });
    expect(list["method.limits"]).toEqual({ version: 0, updatedBy: null, updatedAt: null });
    expect(list.kl_idle_figure).toEqual({ version: 0, updatedBy: null, updatedAt: null });
  });
});

describe("the app role (0010_content_edits.sql)", () => {
  async function asApp<T>(work: (client: Client) => Promise<T>): Promise<T> {
    const client = await db.connect(process.env.DATABASE_URL);
    try {
      return await work(client);
    } finally {
      await client.end();
    }
  }

  it.each([
    ["add a figure row", "INSERT INTO learning_figure_rows (figure, key, lots, area) VALUES ('kl_idle_figure', 'KKR', 1, 5)"],
    ["delete a figure row", "DELETE FROM learning_figure_rows"],
    ["change a row's lots", "UPDATE learning_figure_rows SET lots = 9"],
    ["change a row's key", "UPDATE learning_figure_rows SET key = 'X'"],
    ["delete a text", "DELETE FROM site_text"],
    ["rewrite the change log", "UPDATE change_log SET summary = 'x'"],
    ["delete from the change log", "DELETE FROM change_log"],
  ])("cannot %s", async (_what, sql) => {
    await asApp(async (client) => {
      await expect(client.query(sql)).rejects.toThrow(/permission denied/);
    });
  });

  it("can change a row's area, and add or change a text", async () => {
    await asApp(async (client) => {
      await client.query("BEGIN");
      await client.query("UPDATE learning_figure_rows SET area = 1, version = version + 1 WHERE key = 'KPM'");
      await client.query("INSERT INTO site_text (key, value) VALUES ('method.limits', 'x')");
      await client.query("UPDATE site_text SET value = 'y'");
      await client.query("ROLLBACK");
    });
  });

  it("is refused a text key that is not on the list, even by the owner", async () => {
    await expect(owner.query("INSERT INTO site_text (key, value) VALUES ('scoring.weights', 'x')")).rejects.toThrow(/site_text_key_known/);
  });
});
