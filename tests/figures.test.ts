import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KL_IDLE_FIGURE } from "@/lib/config/kl-idle-figure";
import { PTP_IDLE_FIGURE } from "@/lib/config/ptp-idle-figure";
import { shareArea } from "@/lib/estimates";
import {
  areaField,
  checkFigureEdit,
  FIGURE_IDS,
  FIGURE_NOTHING_CHANGED,
  figureChangeSummary,
  figuresFrom,
  klFigureFrom,
  LOTS_FIXED_MESSAGE,
  ptpFigureFrom,
  rowHectares,
  seedFigureRows,
  type FigureId,
  type FigureRow,
} from "@/lib/figures";
import type { Parcel } from "@/lib/types";

// Ticket 40 (ARCHITECTURE.md §10.8, D24, D25, D28): the learning figures as
// stored rows, the checks on editing them, and the ticket 36 rule that shares
// a row's area among its estimated lots.

const PARCELS = JSON.parse(readFileSync("data/parcels.json", "utf8")) as Parcel[];
const KL = seedFigureRows("kl_idle_figure");
const PTP = seedFigureRows("ptp_idle_figure");

/** The form as the page would send it, with each area as stored. */
function form(rows: readonly FigureRow[], change: Partial<Record<string, string>> = {}) {
  return { rows: rows.map((r) => ({ key: r.key, lots: r.lots, area: change[r.key] ?? String(r.area) })) };
}

function errors(figure: FigureId, rows: readonly FigureRow[], input: unknown) {
  const result = checkFigureEdit(figure, rows, input);
  if (result.ok) throw new Error("expected the edit to be refused");
  return result.errors;
}

describe("the stored figure rows", () => {
  it("are seeded from the code constants, totals only", () => {
    expect(KL).toEqual(KL_IDLE_FIGURE.rows.map((r) => ({ key: r.ministry, lots: r.lots, area: r.areaM2 })));
    expect(PTP).toEqual(PTP_IDLE_FIGURE.rows.map((r) => ({ key: r.state, lots: r.lots, area: r.areaHa })));
    for (const row of [...KL, ...PTP]) expect(Object.keys(row).sort()).toEqual(["area", "key", "lots"]);
  });

  it("rebuild the same figures the code constants hold", () => {
    expect(klFigureFrom(KL)).toEqual(KL_IDLE_FIGURE);
    expect(ptpFigureFrom(PTP)).toEqual(PTP_IDLE_FIGURE);
    expect(figuresFrom({ kl_idle_figure: KL, ptp_idle_figure: PTP })).toEqual({ kl: KL_IDLE_FIGURE, ptp: PTP_IDLE_FIGURE });
  });

  it("fall back to the constants for a figure with no rows (an unseeded database)", () => {
    expect(figuresFrom({ kl_idle_figure: [], ptp_idle_figure: [] })).toEqual({ kl: KL_IDLE_FIGURE, ptp: PTP_IDLE_FIGURE });
  });

  it("hold no column beyond the figure, key, lots, area and version (D24)", () => {
    const sql = readFileSync("db/migrations/0010_content_edits.sql", "utf8");
    const table = /CREATE TABLE learning_figure_rows \(([\s\S]*?)\n\);/.exec(sql)![1]!;
    const columns = table
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[a-z_]+\s+(text|integer|numeric)/.test(l))
      .map((l) => l.split(/\s+/)[0]);
    expect(columns).toEqual(["figure", "key", "lots", "area", "version"]);
  });

  it("are inserted by the migration exactly as the seed writes them, so a migrated database has them without a re-seed", () => {
    const sql = readFileSync("db/migrations/0010_content_edits.sql", "utf8");
    const inserted = [...sql.matchAll(/\('(kl_idle_figure|ptp_idle_figure)', '([^']+)', (\d+), ([\d.]+)\)/g)].map((m) => ({
      figure: m[1],
      key: m[2],
      lots: Number(m[3]),
      area: Number(m[4]),
    }));
    expect(inserted).toEqual(FIGURE_IDS.flatMap((figure) => seedFigureRows(figure).map((r) => ({ figure, ...r }))));
  });

  it("give a Kuala Lumpur area in hectares from m²", () => {
    expect(rowHectares("kl_idle_figure", 90_194)).toBe(9.0194);
    expect(rowHectares("ptp_idle_figure", 4.37249)).toBe(4.37249);
  });
});

describe("shareArea (the ticket 36 rule)", () => {
  it("gives exactly the areas data/parcels.json holds for every figure row", () => {
    for (const figure of FIGURE_IDS) {
      for (const row of seedFigureRows(figure)) {
        const lots = PARCELS.filter(
          (p) => p.estimateOf === figure && (figure === "kl_idle_figure" ? p.ministry : p.state) === row.key,
        );
        expect(lots).toHaveLength(row.lots);
        const shares = shareArea(rowHectares(figure, row.area), lots.map((p) => p.id));
        for (const { id, areaHa } of shares) expect(areaHa).toBe(lots.find((p) => p.id === id)!.areaHa);
      }
    }
  });

  it("shares equally, adds up to the total, and puts the remainder on the last lot by ID", () => {
    const shares = shareArea(1, ["DL-X-003", "DL-X-001", "DL-X-002"]);
    expect(shares.map((s) => s.id)).toEqual(["DL-X-001", "DL-X-002", "DL-X-003"]);
    expect(shares.map((s) => s.areaHa)).toEqual([0.333333, 0.333333, 0.333334]);
    for (const total of [9.0194, 2.7151, 14.571921, 0.000003, 1234.567891]) {
      for (const n of [1, 2, 3, 7, 20]) {
        const ids = Array.from({ length: n }, (_, i) => `L${String(i).padStart(2, "0")}`);
        const sum = shareArea(total, ids).reduce((s, x) => s + x.areaHa, 0);
        expect(Math.abs(sum - total)).toBeLessThan(0.000001);
      }
    }
    expect(shareArea(5, [])).toEqual([]);
  });
});

describe("checkFigureEdit", () => {
  it("accepts a changed area, in the stored order", () => {
    const result = checkFigureEdit("kl_idle_figure", KL, form([...KL].reverse(), { KPM: "95,000.5" }));
    expect(result).toEqual({ ok: true, rows: KL.map((r) => (r.key === "KPM" ? { ...r, area: 95_000.5 } : r)) });
    expect(checkFigureEdit("ptp_idle_figure", PTP, form(PTP, { Melaka: "3.12345" })).ok).toBe(true);
  });

  it("refuses an edit that changes nothing", () => {
    expect(errors("kl_idle_figure", KL, form(KL))).toEqual({ form: FIGURE_NOTHING_CHANGED });
    expect(errors("kl_idle_figure", KL, form(KL, { KPM: "90,194.00" }))).toEqual({ form: FIGURE_NOTHING_CHANGED });
  });

  it("refuses a missing, extra or repeated row", () => {
    const sent = form(KL, { KPM: "1" });
    expect(errors("kl_idle_figure", KL, { rows: sent.rows.slice(1) }).form).toMatch(/missing/);
    expect(errors("kl_idle_figure", KL, { rows: [...sent.rows, { key: "KKR", lots: 1, area: "5" }] }).form).toMatch(/does not have/);
    expect(errors("kl_idle_figure", KL, { rows: [...sent.rows, sent.rows[0]] }).form).toMatch(/twice/);
    expect(errors("kl_idle_figure", KL, null).form).toMatch(/not sent whole/);
    expect(errors("kl_idle_figure", KL, { rows: "x" }).form).toMatch(/not sent whole/);
  });

  it("refuses an unknown figure", () => {
    expect(errors("other_figure" as FigureId, KL, form(KL)).form).toMatch(/no such figure/);
  });

  it("refuses a zero, negative, non-numeric, blank or too large area", () => {
    for (const [area, message] of [
      ["0", /greater than 0/],
      ["-5", /using digits/],
      ["abc", /using digits/],
      ["1e5", /using digits/],
      ["", /Enter an area/],
      ["100,000,001", /at most 100,000,000 m²/],
    ] as const) {
      expect(errors("kl_idle_figure", KL, form(KL, { KPM: area }))[areaField("KPM")]).toMatch(message);
    }
    expect(errors("ptp_idle_figure", PTP, form(PTP, { Melaka: "10001" }))[areaField("Melaka")]).toMatch(/at most 10,000 ha/);
  });

  it("refuses more decimal places than the source figure gives", () => {
    expect(errors("kl_idle_figure", KL, form(KL, { KPM: "1.234" }))[areaField("KPM")]).toMatch(/at most 2 decimal places/);
    expect(errors("ptp_idle_figure", PTP, form(PTP, { Melaka: "1.123456" }))[areaField("Melaka")]).toMatch(/at most 5 decimal places/);
  });

  it("refuses a changed number of lots, which would add or remove estimated lots", () => {
    const sent = form(KL, { KPM: "1" });
    sent.rows = sent.rows.map((r) => (r.key === "JPM" ? { ...r, lots: 3 } : r));
    expect(errors("kl_idle_figure", KL, sent)).toEqual({ [areaField("JPM")]: LOTS_FIXED_MESSAGE });
  });
});

describe("figureChangeSummary", () => {
  it("names each changed row with its old and new area", () => {
    const after = KL.map((r) => (r.key === "KPM" ? { ...r, area: 95_000 } : r));
    expect(figureChangeSummary("kl_idle_figure", KL, after)).toBe("Area KPM: 90,194 → 95,000 m²");
    expect(figureChangeSummary("kl_idle_figure", KL, KL)).toBe("nothing changed");
  });
});
