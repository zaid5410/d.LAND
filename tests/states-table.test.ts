import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { STATE_NAMES } from "@/lib/config/geography";
import { applyFilters, EMPTY_FILTERS, parseFilters, SEARCH_MAX, searchInUrl } from "@/lib/filters";
import { summarisePortfolio } from "@/lib/portfolio";
import {
  DEFAULT_STATE_SORT,
  DEFAULT_STATE_VIEW,
  nextStateSort,
  parseStateView,
  stateBarScale,
  stateRowsShown,
  stateSortText,
  stateViewHref,
  summariseIdleByState,
  summariseStateTable,
  type StateView,
} from "@/lib/states";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeParcel } from "./helpers/builders";

// Ticket 31: the summary-by-state table (artboard 5; ARCHITECTURE.md §10.2, D20).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;
const ministries = [...new Set(parcels.map((p) => p.ministry))].sort();

const view = (over: Partial<StateView> = {}): StateView => ({ ...DEFAULT_STATE_VIEW, ...over });

describe("summariseStateTable", () => {
  it("keeps summariseIdleByState's figures unchanged", () => {
    const table = summariseStateTable(parcels);
    const idle = summariseIdleByState(parcels);
    expect(table.rows).toEqual(idle.rows.map((row, i) => ({ ...row, all: table.rows[i]!.all })));
    expect(table.total).toEqual({ ...idle.total, all: table.total.all });
  });

  it.each([null, ...ministries])("reconciles every parcel with the portfolio totals (ministry %s)", (ministry) => {
    const shown = applyFilters(parcels, { ...EMPTY_FILTERS, ministry });
    const { rows, total } = summariseStateTable(shown);
    const portfolio = summarisePortfolio(parcels, { ...EMPTY_FILTERS, ministry });
    expect(total.all.parcels).toBe(portfolio.parcelCount);
    expect(total.all.ha).toBeCloseTo(portfolio.totalAreaHa, 9);
    // The total is the sum of the rows, and each row counts exactly its state's parcels.
    expect(rows.reduce((n, r) => n + r.all.parcels, 0)).toBe(total.all.parcels);
    for (const row of rows) {
      const inState = shown.filter((p) => p.state === row.state);
      expect(row.all.parcels, row.state).toBe(inState.length);
      expect(row.all.ha).toBeCloseTo(inState.reduce((sum, p) => sum + p.areaHa, 0), 9);
      expect(row.all.parcels).toBeGreaterThanOrEqual(row.combined.parcels + row.unknownParcels);
    }
  });

  it("counts utilised and unknown parcels in all parcels only", () => {
    const { rows, total } = summariseStateTable([
      makeParcel({ id: "A", state: "Johor", utilisation: "idle", areaHa: 2 }),
      makeParcel({ id: "B", state: "Johor", utilisation: "utilised", areaHa: 10 }),
      makeParcel({ id: "C", state: "Johor", utilisation: "unknown", areaHa: 4 }),
    ]);
    const johor = rows.find((r) => r.state === "Johor")!;
    expect(johor.all).toEqual({ parcels: 3, ha: 16 });
    expect(johor.combined).toEqual({ parcels: 1, ha: 2 });
    expect(total.all).toEqual({ parcels: 3, ha: 16 });
  });

  it("gives every state a zero row when there are no parcels", () => {
    const { rows, total } = summariseStateTable([]);
    expect(rows.map((r) => r.state)).toEqual(STATE_NAMES);
    expect(rows.every((r) => r.all.parcels === 0 && r.all.ha === 0)).toBe(true);
    expect(total.all).toEqual({ parcels: 0, ha: 0 });
  });
});

describe("parseStateView and stateViewHref", () => {
  it("defaults to every state, sorted by idle plus underutilised hectares, largest first", () => {
    expect(parseStateView(new URLSearchParams())).toEqual(DEFAULT_STATE_VIEW);
    expect(DEFAULT_STATE_SORT).toEqual({ key: "combined", dir: "desc" });
    expect(stateViewHref(DEFAULT_STATE_VIEW)).toBe("/states");
  });

  it("reads and writes every part of the view, and round-trips", () => {
    const v = view({ ministry: "KPM", q: "Sa", hideEmpty: true, sort: { key: "state", dir: "desc" } });
    const href = stateViewHref(v);
    expect(href).toBe("/states?ministry=KPM&q=Sa&hide=empty&sort=state&dir=desc");
    expect(parseStateView(new URLSearchParams(href.split("?")[1]))).toEqual(v);
  });

  it("leaves out the default sort but keeps a reversed default", () => {
    expect(stateViewHref(view({ sort: { key: "combined", dir: "asc" } }))).toBe("/states?sort=combined&dir=asc");
  });

  it("ignores unknown values and other parameters", () => {
    const v = parseStateView(new URLSearchParams("sort=district&dir=up&hide=yes&state=Johor&utilisation=idle"));
    expect(v).toEqual(DEFAULT_STATE_VIEW);
  });

  it("gives a column its own direction when the URL has none", () => {
    expect(parseStateView(new URLSearchParams("sort=state")).sort).toEqual({ key: "state", dir: "asc" });
    expect(parseStateView(new URLSearchParams("sort=all")).sort).toEqual({ key: "all", dir: "desc" });
  });

  it("reads a server page's plain searchParams object", () => {
    expect(parseStateView({ ministry: "KKM", hide: "empty", sort: ["idle", "state"] })).toEqual(
      view({ ministry: "KKM", hideEmpty: true, sort: { key: "idle", dir: "desc" } }),
    );
  });
});

describe("nextStateSort and stateSortText", () => {
  it("turns the sorted column round, and starts another in its own direction", () => {
    expect(nextStateSort(DEFAULT_STATE_SORT, "combined")).toEqual({ key: "combined", dir: "asc" });
    expect(nextStateSort(DEFAULT_STATE_SORT, "state")).toEqual({ key: "state", dir: "asc" });
    expect(nextStateSort({ key: "state", dir: "asc" }, "idle")).toEqual({ key: "idle", dir: "desc" });
  });

  it("says the sort in words", () => {
    expect(stateSortText(DEFAULT_STATE_SORT)).toBe("Idle + underutilised, largest first");
    expect(stateSortText({ key: "state", dir: "desc" })).toBe("State or territory, Z to A");
    expect(stateSortText({ key: "all", dir: "asc" })).toBe("All parcels, smallest first");
  });
});

describe("stateRowsShown", () => {
  const { rows } = summariseStateTable(parcels);

  it("lists all 16 by default, largest idle plus underutilised area first", () => {
    const listed = stateRowsShown(rows, DEFAULT_STATE_VIEW);
    expect(listed).toHaveLength(16);
    for (let i = 1; i < listed.length; i++) {
      expect(listed[i - 1]!.combined.ha).toBeGreaterThanOrEqual(listed[i]!.combined.ha);
    }
  });

  it("sorts each figure column by hectares, both ways", () => {
    for (const key of ["idle", "underutilised", "combined", "all"] as const) {
      const up = stateRowsShown(rows, view({ sort: { key, dir: "asc" } }));
      for (let i = 1; i < up.length; i++) expect(up[i - 1]![key].ha).toBeLessThanOrEqual(up[i]![key].ha);
      const down = stateRowsShown(rows, view({ sort: { key, dir: "desc" } }));
      for (let i = 1; i < down.length; i++) expect(down[i - 1]![key].ha).toBeGreaterThanOrEqual(down[i]![key].ha);
    }
  });

  it("sorts names A to Z and back", () => {
    const names = stateRowsShown(rows, view({ sort: { key: "state", dir: "asc" } })).map((r) => r.state);
    expect(names).toEqual([...STATE_NAMES].sort((a, b) => a.localeCompare(b, "en-GB", { sensitivity: "base" })));
    expect(stateRowsShown(rows, view({ sort: { key: "state", dir: "desc" } })).map((r) => r.state)).toEqual(
      [...names].reverse(),
    );
  });

  it("keeps rows that tie in geography.ts order, whichever the direction", () => {
    const empty = summariseStateTable([]).rows;
    expect(stateRowsShown(empty, view({ sort: { key: "combined", dir: "desc" } })).map((r) => r.state)).toEqual(STATE_NAMES);
    expect(stateRowsShown(empty, view({ sort: { key: "combined", dir: "asc" } })).map((r) => r.state)).toEqual(STATE_NAMES);
  });

  it("finds states by part of their name, ignoring case", () => {
    expect(stateRowsShown(rows, view({ q: "  sA " })).map((r) => r.state).sort()).toEqual(
      STATE_NAMES.filter((s) => s.toLowerCase().includes("sa")).sort(),
    );
    expect(stateRowsShown(rows, view({ q: "w.p." }))).toHaveLength(3);
    expect(stateRowsShown(rows, view({ q: "nowhere" }))).toEqual([]);
  });

  it("hides states with no idle or underutilised parcels when asked", () => {
    // The 40 synthetic parcels leave some states empty; since ticket 36 the
    // estimated lots fill every state, so the synthetic ones are used here.
    const syntheticRows = summariseStateTable(parcels.filter((p) => p.estimateOf === undefined)).rows;
    const listed = stateRowsShown(syntheticRows, view({ hideEmpty: true }));
    expect(listed.every((r) => r.combined.parcels > 0)).toBe(true);
    expect(listed).toHaveLength(syntheticRows.filter((r) => r.combined.parcels > 0).length);
    expect(listed.length).toBeLessThan(16);
  });

  it("does not change its input", () => {
    const before = rows.map((r) => r.state);
    stateRowsShown(rows, view({ sort: { key: "state", dir: "desc" } }));
    expect(rows.map((r) => r.state)).toEqual(before);
  });
});

describe("stateBarScale", () => {
  it("is the largest idle plus underutilised area of any state", () => {
    const { rows } = summariseStateTable(parcels);
    const largest = [...rows].sort((a, b) => b.combined.ha - a.combined.ha)[0]!;
    expect(stateBarScale(rows)).toEqual({ state: largest.state, ha: largest.combined.ha });
  });

  it("is 0 with no state named when there is none", () => {
    expect(stateBarScale(summariseStateTable([]).rows)).toEqual({ state: null, ha: 0 });
  });
});

describe("searchInUrl", () => {
  it("is the search as the URL holds it, the same as parseFilters reads it back", () => {
    expect(searchInUrl("  w.p. ")).toBe("w.p.");
    expect(searchInUrl("w.p. kuala")).toBe("w.p. kuala");
    expect(searchInUrl("x".repeat(150))).toHaveLength(SEARCH_MAX);
    for (const text of ["", " sa", "Sabah ", "x".repeat(150)]) {
      expect(searchInUrl(text)).toBe(parseFilters({ q: text }).q);
    }
  });
});
