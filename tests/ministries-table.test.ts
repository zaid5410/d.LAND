import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { STATE_NAMES } from "@/lib/config/geography";
import { ministryInfo } from "@/lib/config/ministries";
import { applyFilters, EMPTY_FILTERS } from "@/lib/filters";
import {
  DEFAULT_MINISTRY_SORT,
  DEFAULT_MINISTRY_VIEW,
  idleShare,
  MINISTRY_SORT_KEYS,
  ministryRowsShown,
  ministrySortLabel,
  ministrySortText,
  ministryViewHref,
  nextMinistrySort,
  parseMinistryView,
  shareInUnit,
  summariseByMinistry,
  utilisationSplit,
  type MinistryView,
} from "@/lib/ministries";
import { summarisePortfolio } from "@/lib/portfolio";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeParcel } from "./helpers/builders";

// Ticket 31: the land-by-ministry table (artboard 6; ARCHITECTURE.md §10.2, D20).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;

const view = (over: Partial<MinistryView> = {}): MinistryView => ({ ...DEFAULT_MINISTRY_VIEW, ...over });
const { rows, total } = summariseByMinistry(parcels);

describe("parseMinistryView and ministryViewHref", () => {
  it("defaults to every state, hectares, sorted by total area, largest first", () => {
    expect(parseMinistryView(new URLSearchParams())).toEqual(DEFAULT_MINISTRY_VIEW);
    expect(DEFAULT_MINISTRY_SORT).toEqual({ key: "ha", dir: "desc" });
    expect(ministryViewHref(DEFAULT_MINISTRY_VIEW)).toBe("/admin/ministries");
  });

  it("reads and writes every part of the view, and round-trips", () => {
    const v = view({ state: "Selangor", q: "KKM", unit: "parcels", sort: { key: "share", dir: "asc" } });
    const href = ministryViewHref(v);
    expect(href).toBe("/admin/ministries?state=Selangor&q=KKM&unit=parcels&sort=share&dir=asc");
    expect(parseMinistryView(new URLSearchParams(href.split("?")[1]))).toEqual(v);
  });

  it("ignores unknown values and other parameters", () => {
    expect(parseMinistryView(new URLSearchParams("unit=acres&sort=code&dir=x&ministry=KPM&utilisation=idle"))).toEqual(
      DEFAULT_MINISTRY_VIEW,
    );
  });

  it("gives a column its own direction when the URL has none", () => {
    expect(parseMinistryView(new URLSearchParams("sort=ministry")).sort).toEqual({ key: "ministry", dir: "asc" });
    expect(parseMinistryView(new URLSearchParams("sort=utilisation")).sort).toEqual({ key: "utilisation", dir: "desc" });
  });
});

describe("nextMinistrySort, labels and words", () => {
  it("turns the sorted column round, and starts another in its own direction", () => {
    expect(nextMinistrySort(DEFAULT_MINISTRY_SORT, "ha")).toEqual({ key: "ha", dir: "asc" });
    expect(nextMinistrySort(DEFAULT_MINISTRY_SORT, "ministry")).toEqual({ key: "ministry", dir: "asc" });
    expect(nextMinistrySort({ key: "ministry", dir: "asc" }, "share")).toEqual({ key: "share", dir: "desc" });
  });

  it("names the share column by its unit", () => {
    expect(ministrySortLabel("share", "ha")).toBe("Share of ha");
    expect(ministrySortLabel("share", "parcels")).toBe("Share of parcels");
    expect(MINISTRY_SORT_KEYS.map((k) => ministrySortLabel(k, "ha"))).toEqual([
      "Ministry",
      "Parcels",
      "Hectares",
      "By utilisation",
      "Share of ha",
    ]);
  });

  it("says the sort in words", () => {
    expect(ministrySortText(DEFAULT_MINISTRY_SORT, "ha")).toBe("Hectares, largest first");
    expect(ministrySortText({ key: "ministry", dir: "desc" }, "ha")).toBe("Ministry, Z to A");
    expect(ministrySortText({ key: "utilisation", dir: "desc" }, "parcels")).toBe(
      "By utilisation, most idle or underutilised first",
    );
  });
});

describe("ministryRowsShown", () => {
  it("keeps summariseByMinistry's order by default", () => {
    expect(ministryRowsShown(rows, DEFAULT_MINISTRY_VIEW).map((r) => r.code)).toEqual(rows.map((r) => r.code));
  });

  it("sorts by each column, both ways", () => {
    const check = (key: (typeof MINISTRY_SORT_KEYS)[number], unit: "ha" | "parcels", value: (r: (typeof rows)[number]) => number) => {
      const up = ministryRowsShown(rows, view({ unit, sort: { key, dir: "asc" } }));
      for (let i = 1; i < up.length; i++) expect(value(up[i - 1]!)).toBeLessThanOrEqual(value(up[i]!));
      const down = ministryRowsShown(rows, view({ unit, sort: { key, dir: "desc" } }));
      for (let i = 1; i < down.length; i++) expect(value(down[i - 1]!)).toBeGreaterThanOrEqual(value(down[i]!));
    };
    for (const unit of ["ha", "parcels"] as const) {
      check("parcels", unit, (r) => r.parcels);
      check("ha", unit, (r) => r.ha);
      check("share", unit, (r) => shareInUnit(r, unit)!);
      check("utilisation", unit, (r) => idleShare(r, unit)!);
    }
    const codes = ministryRowsShown(rows, view({ sort: { key: "ministry", dir: "asc" } })).map((r) => r.code);
    expect(codes).toEqual([...codes].sort((a, b) => a.localeCompare(b, "en-GB", { sensitivity: "base" })));
  });

  it("finds ministries by code, English name or Malay name, ignoring case", () => {
    const health = rows.find((r) => r.code === "KKM")!;
    expect(ministryRowsShown(rows, view({ q: "kkm" })).map((r) => r.code)).toEqual(["KKM"]);
    expect(ministryRowsShown(rows, view({ q: "HEALTH" })).map((r) => r.code)).toContain("KKM");
    expect(ministryRowsShown(rows, view({ q: health.nameMs.toLowerCase() })).map((r) => r.code)).toContain("KKM");
    expect(ministryRowsShown(rows, view({ q: "zzzz" }))).toEqual([]);
  });

  it("does not change its input", () => {
    const before = rows.map((r) => r.code);
    ministryRowsShown(rows, view({ sort: { key: "ministry", dir: "desc" } }));
    expect(rows.map((r) => r.code)).toEqual(before);
  });
});

describe("utilisationSplit, idleShare and shareInUnit", () => {
  it.each(["ha", "parcels"] as const)("splits every row and the total into parts that add up to it (%s)", (unit) => {
    for (const figures of [...rows, total]) {
      const parts = utilisationSplit(figures, unit);
      const whole = unit === "ha" ? figures.ha : figures.parcels;
      expect(parts.reduce((sum, p) => sum + p.value, 0)).toBeCloseTo(whole, 9);
      expect(parts.reduce((sum, p) => sum + p.percent, 0)).toBeCloseTo(100, 9);
      expect(parts.every((p) => p.value > 0)).toBe(true);
    }
  });

  it("keeps the parts in display order and leaves out parts of nothing", () => {
    const { rows: [row] } = summariseByMinistry([
      makeParcel({ id: "A", ministry: "KKM", utilisation: "unknown", areaHa: 3 }),
      makeParcel({ id: "B", ministry: "KKM", utilisation: "idle", areaHa: 1 }),
    ]);
    expect(utilisationSplit(row!, "ha")).toEqual([
      { utilisation: "idle", value: 1, percent: 25 },
      { utilisation: "unknown", value: 3, percent: 75 },
    ]);
    expect(utilisationSplit(row!, "parcels").map((p) => p.percent)).toEqual([50, 50]);
    expect(idleShare(row!, "ha")).toBe(25);
    expect(idleShare(row!, "parcels")).toBe(50);
  });

  it("has no split or share for nothing", () => {
    const empty = summariseByMinistry([]).total;
    expect(utilisationSplit(empty, "ha")).toEqual([]);
    expect(idleShare(empty, "ha")).toBeNull();
    expect(shareInUnit(empty, "parcels")).toBeNull();
  });

  it("reads the share in the unit chosen", () => {
    for (const row of rows) {
      expect(shareInUnit(row, "ha")).toBe(row.areaShare);
      expect(shareInUnit(row, "parcels")).toBe(row.parcelShare);
    }
  });
});

describe("the total row reconciles for every state filter", () => {
  it.each([null, ...STATE_NAMES])("state %s", (state) => {
    const summary = summariseByMinistry(applyFilters(parcels, { ...EMPTY_FILTERS, state }));
    const portfolio = summarisePortfolio(parcels, { ...EMPTY_FILTERS, state });
    expect(summary.total.parcels).toBe(portfolio.parcelCount);
    expect(summary.total.ha).toBeCloseTo(portfolio.totalAreaHa, 9);
    // A search never changes the total: it only chooses which rows are listed.
    const listed = ministryRowsShown(summary.rows, view({ state, q: "KK" }));
    expect(listed.every((r) => ministryInfo(r.code) !== undefined)).toBe(true);
    expect(summary.rows.reduce((n, r) => n + r.parcels, 0)).toBe(summary.total.parcels);
  });
});
