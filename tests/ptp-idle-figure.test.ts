import { describe, expect, it } from "vitest";
import { STATE_NAMES } from "@/lib/config/geography";
import { KL_IDLE_FIGURE, figureTotals } from "@/lib/config/kl-idle-figure";
import {
  PTP_IDLE_FIGURE,
  ptpFigureRows,
  ptpFigureTotals,
  type PtpIdleFigure,
} from "@/lib/config/ptp-idle-figure";
import { isIsoDate } from "@/lib/validation";

// Ticket 34 (D24): the idle-land figure for Pesuruhjaya Tanah Persekutuan, by state, for learning only.

describe("PTP_IDLE_FIGURE", () => {
  it("totals 58 idle lots and 234.683 ha, out of 60 lots listed", () => {
    const totals = ptpFigureTotals(PTP_IDLE_FIGURE);
    expect(totals.lots).toBe(58);
    expect(totals.ha).toBeCloseTo(234.683, 9);
    expect(PTP_IDLE_FIGURE.source.lotsListed).toBe(60);
    expect(PTP_IDLE_FIGURE.source.lotsListed - totals.lots).toBe(2);
  });

  it("names its holder and gives ISO dates", () => {
    expect(PTP_IDLE_FIGURE.holder).toBe("Pesuruhjaya Tanah Persekutuan (PTP)");
    expect(PTP_IDLE_FIGURE.utilisation).toBe("idle");
    expect(PTP_IDLE_FIGURE.source.asOf).toBe("2026-04-24");
    expect(PTP_IDLE_FIGURE.source.latestRegistration).toBe("2021-04-21");
    expect(isIsoDate(PTP_IDLE_FIGURE.source.asOf)).toBe(true);
    expect(isIsoDate(PTP_IDLE_FIGURE.source.latestRegistration)).toBe(true);
  });

  it("has one row per known state, each with whole positive lots and a positive area", () => {
    const states = PTP_IDLE_FIGURE.rows.map((r) => r.state);
    expect(new Set(states).size).toBe(states.length);
    expect(states).toHaveLength(13);
    for (const row of PTP_IDLE_FIGURE.rows) {
      expect(STATE_NAMES, row.state).toContain(row.state);
      expect(Number.isInteger(row.lots) && row.lots > 0, row.state).toBe(true);
      expect(row.areaHa, row.state).toBeGreaterThan(0);
    }
  });

  it("holds the owner's figures by state exactly", () => {
    const byState = Object.fromEntries(PTP_IDLE_FIGURE.rows.map((r) => [r.state, [r.lots, r.areaHa]]));
    expect(byState).toEqual({
      "W.P. Labuan": [1, 101.3],
      Selangor: [3, 75.48609],
      Terengganu: [15, 23.90402],
      "Negeri Sembilan": [2, 18.91235],
      "W.P. Kuala Lumpur": [4, 5.5371],
      Perak: [5, 4.37249],
      Melaka: [20, 2.7151],
      Sabah: [1, 0.614],
      Sarawak: [1, 0.6055],
      Pahang: [1, 0.4046],
      "Pulau Pinang": [1, 0.3785],
      Kelantan: [2, 0.3025],
      Johor: [2, 0.15075],
    });
  });

  it("is kept apart from the Kuala Lumpur figure", () => {
    // The 4 PTP lots in Kuala Lumpur come from a different list; ticket 33's figure stays at 11 lots, 41.65 ha.
    expect(figureTotals(KL_IDLE_FIGURE).lots).toBe(11);
    expect(figureTotals(KL_IDLE_FIGURE).ha).toBeCloseTo(41.654121, 6);
  });

  it("is frozen, rows and source included", () => {
    expect(Object.isFrozen(PTP_IDLE_FIGURE)).toBe(true);
    expect(Object.isFrozen(PTP_IDLE_FIGURE.source)).toBe(true);
    expect(Object.isFrozen(PTP_IDLE_FIGURE.rows)).toBe(true);
    for (const row of PTP_IDLE_FIGURE.rows) expect(Object.isFrozen(row)).toBe(true);
  });

  // The owner's rule (D24): state totals only. Adding a lot, PT or title number,
  // a JKPTG file number, a mukim, district, date or land use means adding a
  // field, and this test fails.
  it("holds only the allowed fields", () => {
    expect(Object.keys(PTP_IDLE_FIGURE).sort()).toEqual(["holder", "rows", "source", "utilisation"]);
    expect(Object.keys(PTP_IDLE_FIGURE.source).sort()).toEqual([
      "asOf",
      "latestRegistration",
      "lotsListed",
      "system",
      "title",
    ]);
    for (const row of PTP_IDLE_FIGURE.rows) expect(Object.keys(row).sort()).toEqual(["areaHa", "lots", "state"]);
  });
});

describe("ptpFigureRows", () => {
  it("adds shares, largest area first", () => {
    const rows = ptpFigureRows(PTP_IDLE_FIGURE);
    expect(rows.map((r) => r.state)).toEqual([
      "W.P. Labuan",
      "Selangor",
      "Terengganu",
      "Negeri Sembilan",
      "W.P. Kuala Lumpur",
      "Perak",
      "Melaka",
      "Sabah",
      "Sarawak",
      "Pahang",
      "Pulau Pinang",
      "Kelantan",
      "Johor",
    ]);
    expect(rows[0]).toMatchObject({ state: "W.P. Labuan", lots: 1, ha: 101.3 });
    expect(rows[0]!.sharePct).toBeCloseTo((101.3 / 234.683) * 100, 9);
    expect(rows.reduce((s, r) => s + r.sharePct, 0)).toBeCloseTo(100, 9);
    expect(rows.reduce((s, r) => s + r.lots, 0)).toBe(58);
  });

  it("breaks ties by state name and rejects an unknown state", () => {
    const tie: PtpIdleFigure = {
      ...PTP_IDLE_FIGURE,
      rows: [
        { state: "Sabah", lots: 1, areaHa: 1 },
        { state: "Johor", lots: 1, areaHa: 1 },
      ],
    };
    expect(ptpFigureRows(tie).map((r) => r.state)).toEqual(["Johor", "Sabah"]);
    expect(() => ptpFigureRows({ ...PTP_IDLE_FIGURE, rows: [{ state: "Atlantis", lots: 1, areaHa: 1 }] })).toThrow(
      /Atlantis/,
    );
  });

  it("gives every row a share of 0 when the area is zero", () => {
    const empty: PtpIdleFigure = { ...PTP_IDLE_FIGURE, rows: [{ state: "Johor", lots: 1, areaHa: 0 }] };
    expect(ptpFigureRows(empty)[0]!.sharePct).toBe(0);
  });
});
