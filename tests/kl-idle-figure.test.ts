import { describe, expect, it } from "vitest";
import { STATE_NAMES } from "@/lib/config/geography";
import { ministryInfo } from "@/lib/config/ministries";
import {
  KL_IDLE_FIGURE,
  figureRows,
  figureTotals,
  type IdleLandFigure,
} from "@/lib/config/kl-idle-figure";
import { isIsoDate } from "@/lib/validation";

// Ticket 33 (D24): the idle-land figure for W.P. Kuala Lumpur, for learning only.

describe("KL_IDLE_FIGURE", () => {
  it("totals 11 idle lots and 41.65 ha", () => {
    const totals = figureTotals(KL_IDLE_FIGURE);
    expect(totals.lots).toBe(11);
    expect(totals.ha).toBeCloseTo(41.654121, 6);
  });

  it("names a real state and an ISO registration date", () => {
    expect(STATE_NAMES).toContain(KL_IDLE_FIGURE.state);
    expect(KL_IDLE_FIGURE.utilisation).toBe("idle");
    expect(isIsoDate(KL_IDLE_FIGURE.source.latestRegistration)).toBe(true);
    expect(KL_IDLE_FIGURE.source.asOf).toBeNull();
  });

  it("has one row per known ministry, each with whole positive lots and a positive area", () => {
    const codes = KL_IDLE_FIGURE.rows.map((r) => r.ministry);
    expect(new Set(codes).size).toBe(codes.length);
    for (const row of KL_IDLE_FIGURE.rows) {
      expect(ministryInfo(row.ministry), row.ministry).toBeDefined();
      expect(Number.isInteger(row.lots) && row.lots > 0, row.ministry).toBe(true);
      expect(row.areaM2, row.ministry).toBeGreaterThan(0);
    }
  });

  it("is frozen, rows and source included", () => {
    expect(Object.isFrozen(KL_IDLE_FIGURE)).toBe(true);
    expect(Object.isFrozen(KL_IDLE_FIGURE.source)).toBe(true);
    expect(Object.isFrozen(KL_IDLE_FIGURE.rows)).toBe(true);
    for (const row of KL_IDLE_FIGURE.rows) expect(Object.isFrozen(row)).toBe(true);
  });

  // The owner's rule (D24): totals only. Adding a lot number, title, coordinate
  // or place name means adding a field, and this test fails.
  it("holds only the allowed fields", () => {
    expect(Object.keys(KL_IDLE_FIGURE).sort()).toEqual(["rows", "source", "state", "utilisation"]);
    expect(Object.keys(KL_IDLE_FIGURE.source).sort()).toEqual([
      "asOf",
      "latestRegistration",
      "publisher",
      "title",
      "unit",
    ]);
    for (const row of KL_IDLE_FIGURE.rows) expect(Object.keys(row).sort()).toEqual(["areaM2", "lots", "ministry"]);
  });
});

describe("figureRows", () => {
  it("adds names, hectares and shares, largest area first", () => {
    const rows = figureRows(KL_IDLE_FIGURE);
    expect(rows.map((r) => r.ministry)).toEqual(["KPKT", "KKD", "KPM", "KPKM", "JPM"]);
    expect(rows[0]).toMatchObject({ nameEn: ministryInfo("KPKT")!.nameEn, lots: 1 });
    expect(rows[0]!.ha).toBeCloseTo(14.571921, 6);
    expect(rows.reduce((s, r) => s + r.sharePct, 0)).toBeCloseTo(100, 9);
    expect(rows.reduce((s, r) => s + r.lots, 0)).toBe(figureTotals(KL_IDLE_FIGURE).lots);
  });

  it("breaks ties by code and rejects an unknown ministry", () => {
    const tie: IdleLandFigure = {
      ...KL_IDLE_FIGURE,
      rows: [
        { ministry: "KPM", lots: 1, areaM2: 100 },
        { ministry: "KKM", lots: 1, areaM2: 100 },
      ],
    };
    expect(figureRows(tie).map((r) => r.ministry)).toEqual(["KKM", "KPM"]);
    expect(() => figureRows({ ...KL_IDLE_FIGURE, rows: [{ ministry: "XYZ", lots: 1, areaM2: 1 }] })).toThrow(
      /XYZ/,
    );
  });

  it("gives every row a share of 0 when the area is zero", () => {
    const empty: IdleLandFigure = { ...KL_IDLE_FIGURE, rows: [{ ministry: "KPM", lots: 1, areaM2: 0 }] };
    expect(figureRows(empty)[0]!.sharePct).toBe(0);
  });
});
