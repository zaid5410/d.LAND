import { describe, expect, it } from "vitest";
import { STATE_NAMES } from "@/lib/config/geography";
import { ministryInfo } from "@/lib/config/ministries";
import {
  OFFICIAL_KL_IDLE,
  officialFigureRows,
  officialFigureTotals,
  type OfficialFigure,
} from "@/lib/config/official-figures";
import { isIsoDate } from "@/lib/validation";

// Ticket 33 (D24): the official aggregate figure for W.P. Kuala Lumpur.

describe("OFFICIAL_KL_IDLE", () => {
  it("totals 11 idle lots and 41.65 ha", () => {
    const totals = officialFigureTotals(OFFICIAL_KL_IDLE);
    expect(totals.lots).toBe(11);
    expect(totals.ha).toBeCloseTo(41.654121, 6);
  });

  it("names a real state and an ISO registration date", () => {
    expect(STATE_NAMES).toContain(OFFICIAL_KL_IDLE.state);
    expect(OFFICIAL_KL_IDLE.utilisation).toBe("idle");
    expect(isIsoDate(OFFICIAL_KL_IDLE.source.latestRegistration)).toBe(true);
    expect(OFFICIAL_KL_IDLE.source.asOf).toBeNull();
  });

  it("has one row per known ministry, each with whole positive lots and a positive area", () => {
    const codes = OFFICIAL_KL_IDLE.rows.map((r) => r.ministry);
    expect(new Set(codes).size).toBe(codes.length);
    for (const row of OFFICIAL_KL_IDLE.rows) {
      expect(ministryInfo(row.ministry), row.ministry).toBeDefined();
      expect(Number.isInteger(row.lots) && row.lots > 0, row.ministry).toBe(true);
      expect(row.areaM2, row.ministry).toBeGreaterThan(0);
    }
  });

  it("is frozen, rows and source included", () => {
    expect(Object.isFrozen(OFFICIAL_KL_IDLE)).toBe(true);
    expect(Object.isFrozen(OFFICIAL_KL_IDLE.source)).toBe(true);
    expect(Object.isFrozen(OFFICIAL_KL_IDLE.rows)).toBe(true);
    for (const row of OFFICIAL_KL_IDLE.rows) expect(Object.isFrozen(row)).toBe(true);
  });

  // The owner's rule (D24): totals only. Adding a lot number, title, coordinate
  // or place name means adding a field, and this test fails.
  it("holds only the allowed fields", () => {
    expect(Object.keys(OFFICIAL_KL_IDLE).sort()).toEqual(["rows", "source", "state", "utilisation"]);
    expect(Object.keys(OFFICIAL_KL_IDLE.source).sort()).toEqual([
      "asOf",
      "latestRegistration",
      "publisher",
      "title",
      "unit",
    ]);
    for (const row of OFFICIAL_KL_IDLE.rows) expect(Object.keys(row).sort()).toEqual(["areaM2", "lots", "ministry"]);
  });
});

describe("officialFigureRows", () => {
  it("adds names, hectares and shares, largest area first", () => {
    const rows = officialFigureRows(OFFICIAL_KL_IDLE);
    expect(rows.map((r) => r.ministry)).toEqual(["KPKT", "KKD", "KPM", "KPKM", "JPM"]);
    expect(rows[0]).toMatchObject({ nameEn: ministryInfo("KPKT")!.nameEn, lots: 1 });
    expect(rows[0]!.ha).toBeCloseTo(14.571921, 6);
    expect(rows.reduce((s, r) => s + r.sharePct, 0)).toBeCloseTo(100, 9);
    expect(rows.reduce((s, r) => s + r.lots, 0)).toBe(officialFigureTotals(OFFICIAL_KL_IDLE).lots);
  });

  it("breaks ties by code and rejects an unknown ministry", () => {
    const tie: OfficialFigure = {
      ...OFFICIAL_KL_IDLE,
      rows: [
        { ministry: "KPM", lots: 1, areaM2: 100 },
        { ministry: "KKM", lots: 1, areaM2: 100 },
      ],
    };
    expect(officialFigureRows(tie).map((r) => r.ministry)).toEqual(["KKM", "KPM"]);
    expect(() => officialFigureRows({ ...OFFICIAL_KL_IDLE, rows: [{ ministry: "XYZ", lots: 1, areaM2: 1 }] })).toThrow(
      /XYZ/,
    );
  });

  it("gives every row a share of 0 when the area is zero", () => {
    const empty: OfficialFigure = { ...OFFICIAL_KL_IDLE, rows: [{ ministry: "KPM", lots: 1, areaM2: 0 }] };
    expect(officialFigureRows(empty)[0]!.sharePct).toBe(0);
  });
});
