import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { STATE_NAMES } from "@/lib/config/geography";
import { MINISTRY_CODES, ministryInfo } from "@/lib/config/ministries";
import { applyFilters, EMPTY_FILTERS, parseFilters, type ParcelFilters } from "@/lib/filters";
import { ministryRegisterLink, SUMMARY_UTILISATIONS, summariseByMinistry, type LandFigure } from "@/lib/ministries";
import { summarisePortfolio } from "@/lib/portfolio";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeParcel } from "./helpers/builders";

// Ticket 24: land summary by ministry (ARCHITECTURE.md §10.2, §10.3, D20).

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

const filterCases: [string, Partial<ParcelFilters>][] = [
  ["no filter", {}],
  ["Selangor", { state: "Selangor" }],
  ["Sabah", { state: "Sabah" }],
  ["W.P. Labuan", { state: "W.P. Labuan" }],
  ["a state with no parcels", { state: "Nowhere" }],
];

describe("summariseByMinistry", () => {
  it("has one row per ministry holding parcels, with its full names", () => {
    const { rows } = summariseByMinistry(parcels);
    const used = new Set(parcels.map((p) => p.ministry));
    expect(rows.map((r) => r.code).sort()).toEqual([...used].sort());
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const row of rows) {
      expect(MINISTRY_CODES).toContain(row.code);
      const info = ministryInfo(row.code)!;
      expect(row.nameEn).toBe(info.nameEn);
      expect(row.nameMs).toBe(info.nameMs);
    }
  });

  it("counts each ministry's parcels and hectares, split by utilisation, from the data", () => {
    for (const row of summariseByMinistry(parcels).rows) {
      const held = parcels.filter((p) => p.ministry === row.code);
      expectFigure(row, figureOf(held));
      for (const u of SUMMARY_UTILISATIONS) {
        expectFigure(row.byUtilisation[u], figureOf(held.filter((p) => p.utilisation === u)));
      }
    }
  });

  it.each(filterCases)("each ministry's utilisation figures add up to its totals (%s)", (_name, extra) => {
    const { rows, total } = summariseByMinistry(applyFilters(parcels, { ...EMPTY_FILTERS, ...extra }));
    for (const row of [...rows, total]) {
      expect(SUMMARY_UTILISATIONS.reduce((s, u) => s + row.byUtilisation[u].parcels, 0)).toBe(row.parcels);
      expect(SUMMARY_UTILISATIONS.reduce((s, u) => s + row.byUtilisation[u].ha, 0)).toBeCloseTo(row.ha, 9);
    }
  });

  it.each(filterCases)("the rows add up to the total row (%s)", (_name, extra) => {
    const { rows, total } = summariseByMinistry(applyFilters(parcels, { ...EMPTY_FILTERS, ...extra }));
    expect(total.parcels).toBe(rows.reduce((s, r) => s + r.parcels, 0));
    expect(total.ha).toBeCloseTo(rows.reduce((s, r) => s + r.ha, 0), 9);
    for (const u of SUMMARY_UTILISATIONS) {
      expect(total.byUtilisation[u].parcels).toBe(rows.reduce((s, r) => s + r.byUtilisation[u].parcels, 0));
      expect(total.byUtilisation[u].ha).toBeCloseTo(rows.reduce((s, r) => s + r.byUtilisation[u].ha, 0), 9);
    }
    if (rows.length > 0) {
      expect(rows.reduce((s, r) => s + r.parcelShare!, 0)).toBeCloseTo(100, 9);
      expect(rows.reduce((s, r) => s + r.areaShare!, 0)).toBeCloseTo(100, 9);
    }
  });

  it.each(filterCases)("the total matches summarisePortfolio's parcel count and area (%s)", (_name, extra) => {
    const filters = { ...EMPTY_FILTERS, ...extra };
    const { total } = summariseByMinistry(applyFilters(parcels, filters));
    const portfolio = summarisePortfolio(parcels, filters);
    expect(total.parcels).toBe(portfolio.parcelCount);
    expect(total.ha).toBeCloseTo(portfolio.totalAreaHa, 2);
  });

  it("sorts by total area, largest first", () => {
    const { rows } = summariseByMinistry(parcels);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.ha).toBeGreaterThanOrEqual(rows[i]!.ha);
  });

  it("breaks ties in area by parcel count, then by code", () => {
    const { rows } = summariseByMinistry([
      makeParcel({ id: "A", ministry: "KPM", areaHa: 4 }),
      makeParcel({ id: "B", ministry: "KKM", areaHa: 2 }),
      makeParcel({ id: "C", ministry: "KKM", areaHa: 2 }),
      makeParcel({ id: "D", ministry: "MOF", areaHa: 4 }),
      makeParcel({ id: "E", ministry: "KBS", areaHa: 10 }),
    ]);
    expect(rows.map((r) => r.code)).toEqual(["KBS", "KKM", "KPM", "MOF"]);
  });

  it("gives each ministry's share of all parcels and hectares, as percentages", () => {
    const { rows, total } = summariseByMinistry([
      makeParcel({ id: "A", ministry: "KPM", areaHa: 30, utilisation: "idle" }),
      makeParcel({ id: "B", ministry: "KPM", areaHa: 10, utilisation: "unknown" }),
      makeParcel({ id: "C", ministry: "KKM", areaHa: 60, utilisation: "utilised" }),
      makeParcel({ id: "D", ministry: "MOF", areaHa: 0.5, utilisation: "underutilised" }),
    ]);
    const kpm = rows.find((r) => r.code === "KPM")!;
    expect(kpm.parcels).toBe(2);
    expect(kpm.ha).toBe(40);
    expect(kpm.parcelShare).toBe(50);
    expect(kpm.areaShare).toBeCloseTo((40 / 100.5) * 100, 9);
    expect(kpm.byUtilisation).toEqual({
      idle: { parcels: 1, ha: 30 },
      underutilised: { parcels: 0, ha: 0 },
      utilised: { parcels: 0, ha: 0 },
      unknown: { parcels: 1, ha: 10 },
    });
    expect(total).toMatchObject({ parcels: 4, ha: 100.5, parcelShare: 100, areaShare: 100 });
    expect(total.byUtilisation.unknown).toEqual({ parcels: 1, ha: 10 });
  });

  it("gives no rows, zero totals and no shares for no parcels", () => {
    const { rows, total } = summariseByMinistry([]);
    expect(rows).toEqual([]);
    expect(total).toEqual({
      parcels: 0,
      ha: 0,
      byUtilisation: {
        idle: { parcels: 0, ha: 0 },
        underutilised: { parcels: 0, ha: 0 },
        utilised: { parcels: 0, ha: 0 },
        unknown: { parcels: 0, ha: 0 },
      },
      parcelShare: null,
      areaShare: null,
    });
  });

  it("covers every state's parcels: no parcel is dropped", () => {
    for (const state of STATE_NAMES) {
      const inState = applyFilters(parcels, { ...EMPTY_FILTERS, state });
      expect(summariseByMinistry(inState).total.parcels, state).toBe(inState.length);
    }
  });

  it("refuses a parcel whose ministry is not listed", () => {
    expect(() => summariseByMinistry([makeParcel({ ministry: "NOPE" })])).toThrow(RangeError);
  });

  it("does not change its input", () => {
    const input = parcels.map((p) => ({ ...p }));
    const before = JSON.stringify(input);
    summariseByMinistry(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("ministryRegisterLink", () => {
  it("links to the register filtered to one ministry", () => {
    expect(ministryRegisterLink("KKM")).toBe("/land?ministry=KKM");
  });

  it("keeps the state filter, so the register lists exactly the parcels counted", () => {
    const href = ministryRegisterLink("KPM", "W.P. Kuala Lumpur");
    expect(href).toBe("/land?state=W.P.+Kuala+Lumpur&ministry=KPM");
    const filters = parseFilters(new URLSearchParams(href.split("?")[1]));
    const row = summariseByMinistry(applyFilters(parcels, { ...EMPTY_FILTERS, state: "W.P. Kuala Lumpur" })).rows.find(
      (r) => r.code === "KPM",
    );
    expect(applyFilters(parcels, filters)).toHaveLength(row?.parcels ?? 0);
  });
});
