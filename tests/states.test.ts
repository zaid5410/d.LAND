import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { STATE_NAMES } from "@/lib/config/geography";
import { applyFilters, EMPTY_FILTERS, parseFilters, type ParcelFilters } from "@/lib/filters";
import { summarisePortfolio } from "@/lib/portfolio";
import { registerLinkFor, summariseIdleByState, unknownNote, type LandFigure } from "@/lib/states";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeParcel } from "./helpers/builders";

// Ticket 25: idle and underutilised land by state (ARCHITECTURE.md §10.2, D20).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;

function figureOf(list: readonly Parcel[]): LandFigure {
  return { parcels: list.length, ha: list.reduce((sum, p) => sum + p.areaHa, 0) };
}

function expectFigure(actual: LandFigure, expected: LandFigure) {
  expect(actual.parcels).toBe(expected.parcels);
  expect(actual.ha).toBeCloseTo(expected.ha, 9);
}

describe("summariseIdleByState", () => {
  it("lists exactly the 16 states and territories, in the order of geography.ts", () => {
    const { rows } = summariseIdleByState(parcels);
    expect(rows).toHaveLength(16);
    expect(rows.map((r) => r.state)).toEqual(STATE_NAMES);
  });

  it("lists every state even with no parcels, with zero figures", () => {
    const { rows, total } = summariseIdleByState([]);
    expect(rows.map((r) => r.state)).toEqual(STATE_NAMES);
    for (const row of [...rows, total]) {
      expect(row).toMatchObject({
        idle: { parcels: 0, ha: 0 },
        underutilised: { parcels: 0, ha: 0 },
        combined: { parcels: 0, ha: 0 },
        unknownParcels: 0,
      });
    }
  });

  it("shows 0 parcels and 0 ha for a state whose parcels are neither idle nor underutilised", () => {
    // Among the 40 synthetic parcels, W.P. Labuan has only utilised and unknown
    // ones. (Since ticket 36 an estimated lot makes every state hold idle land.)
    const synthetic = parcels.filter((p) => p.estimateOf === undefined);
    const labuan = synthetic.filter((p) => p.state === "W.P. Labuan");
    expect(labuan.length).toBeGreaterThan(0);
    expect(labuan.some((p) => p.utilisation === "idle" || p.utilisation === "underutilised")).toBe(false);
    const row = summariseIdleByState(synthetic).rows.find((r) => r.state === "W.P. Labuan")!;
    expect(row.combined).toEqual({ parcels: 0, ha: 0 });
  });

  it("counts each state's idle and underutilised parcels and hectares from the data", () => {
    const { rows } = summariseIdleByState(parcels);
    for (const row of rows) {
      const inState = parcels.filter((p) => p.state === row.state);
      const idle = inState.filter((p) => p.utilisation === "idle");
      const under = inState.filter((p) => p.utilisation === "underutilised");
      expectFigure(row.idle, figureOf(idle));
      expectFigure(row.underutilised, figureOf(under));
      expectFigure(row.combined, figureOf([...idle, ...under]));
      expect(row.unknownParcels).toBe(inState.filter((p) => p.utilisation === "unknown").length);
    }
  });

  it("has a total row that is the sum of the states", () => {
    const { rows, total } = summariseIdleByState(parcels);
    for (const key of ["idle", "underutilised", "combined"] as const) {
      expect(total[key].parcels).toBe(rows.reduce((s, r) => s + r[key].parcels, 0));
      expect(total[key].ha).toBe(rows.reduce((s, r) => s + r[key].ha, 0));
    }
    expect(total.unknownParcels).toBe(rows.reduce((s, r) => s + r.unknownParcels, 0));
    expect(total.combined.parcels).toBe(total.idle.parcels + total.underutilised.parcels);
  });

  const filterCases: [string, Partial<ParcelFilters>][] = [
    ["no filter", {}],
    ["ministry KPM", { ministry: "KPM" }],
    ["ministry KKM", { ministry: "KKM" }],
    ["a ministry with no parcels", { ministry: "NONE" }],
  ];

  it.each(filterCases)("matches applyFilters for idle and underutilised (%s)", (_name, extra) => {
    const filtered = applyFilters(parcels, { ...EMPTY_FILTERS, ...extra });
    const { total } = summariseIdleByState(filtered);
    for (const utilisation of ["idle", "underutilised"] as const) {
      const expected = applyFilters(parcels, { ...EMPTY_FILTERS, ...extra, utilisation: [utilisation] });
      expectFigure(total[utilisation], figureOf(expected));
      // The same figures the Overview's portfolio summary gives for that filter.
      const portfolio = summarisePortfolio(parcels, { ...EMPTY_FILTERS, ...extra, utilisation: [utilisation] });
      expect(total[utilisation].parcels).toBe(portfolio.parcelCount);
      expect(total[utilisation].ha).toBeCloseTo(portfolio.totalAreaHa, 9);
    }
    const unknown = applyFilters(parcels, { ...EMPTY_FILTERS, ...extra, utilisation: ["unknown"] });
    expect(total.unknownParcels).toBe(unknown.length);
  });

  it("leaves unknown and utilised parcels out of the totals, and counts the unknown ones", () => {
    const { total } = summariseIdleByState([
      makeParcel({ id: "A", state: "Johor", utilisation: "idle", areaHa: 2 }),
      makeParcel({ id: "B", state: "Johor", utilisation: "underutilised", areaHa: 3.5 }),
      makeParcel({ id: "C", state: "Johor", utilisation: "unknown", areaHa: 100 }),
      makeParcel({ id: "D", state: "Sabah", utilisation: "unknown", areaHa: 50 }),
      makeParcel({ id: "E", state: "Sabah", utilisation: "utilised", areaHa: 70 }),
    ]);
    expect(total).toEqual({
      idle: { parcels: 1, ha: 2 },
      underutilised: { parcels: 1, ha: 3.5 },
      combined: { parcels: 2, ha: 5.5 },
      unknownParcels: 2,
    });
  });

  it("refuses a parcel whose state is not one of the 16", () => {
    expect(() => summariseIdleByState([makeParcel({ state: "Nowhere" })])).toThrow(RangeError);
  });

  it("does not change its input", () => {
    const input = parcels.map((p) => ({ ...p }));
    const before = JSON.stringify(input);
    summariseIdleByState(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("registerLinkFor", () => {
  it("links to the register filtered to one state and one utilisation", () => {
    expect(registerLinkFor("Johor", "idle")).toBe("/land?state=Johor&utilisation=idle");
    expect(registerLinkFor("W.P. Kuala Lumpur", "underutilised")).toBe(
      "/land?state=W.P.+Kuala+Lumpur&utilisation=underutilised",
    );
  });

  it("keeps the ministry filter, so the register lists exactly the parcels counted", () => {
    const href = registerLinkFor("Selangor", "idle", "KPM");
    expect(href).toBe("/land?state=Selangor&ministry=KPM&utilisation=idle");
    const filters = parseFilters(new URLSearchParams(href.split("?")[1]));
    const row = summariseIdleByState(applyFilters(parcels, { ...EMPTY_FILTERS, ministry: "KPM" })).rows.find(
      (r) => r.state === "Selangor",
    )!;
    expect(applyFilters(parcels, filters)).toHaveLength(row.idle.parcels);
  });
});

describe("unknownNote", () => {
  it("states how many parcels are left out", () => {
    expect(unknownNote(0)).toBe("0 parcels with unknown utilisation are not included.");
    expect(unknownNote(1)).toBe("1 parcel with unknown utilisation is not included.");
    expect(unknownNote(9)).toBe("9 parcels with unknown utilisation are not included.");
  });
});
